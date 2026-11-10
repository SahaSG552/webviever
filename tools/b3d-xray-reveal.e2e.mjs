/**
 * E2E: пункт 8 — в рентгене скрытые грани ПРОЯВЛЯЮТСЯ, когда убирают
 *      перекрывающий элемент.
 *
 *   node tools/b3d-xray-reveal.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ SAMPLE=LMZHF673D1.b3d node tools/b3d-xray-reveal.e2e.mjs
 *
 * Сценарий (жалоба пользователя: «скрыл все объекты кроме этого — грани
 * остались невидимыми»):
 *   1. модель загружена, режим «рентген», выделена панель A;
 *   2. A перекрыта ⇒ её рёбра рисуются ПУНКТИРОМ (скрытые), материал выделения
 *      «скрытый» (opacity ≈ 0.12);
 *   3. убираются ВСЕ перекрывающие A объекты (предки A остаются: они держат
 *      узел, а не закрывают его) ⇒ пересчёт видимости граней:
 *        • рёбра A стали СПЛОШНЫМИ (пунктир скрытых исчез),
 *        • материал выделения стал «видимым» (opacity ≈ 0.7);
 *   4. перекрыватели возвращаются ⇒ A снова «скрыта».
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE = process.env.SAMPLE || 'LMZHF673D1.b3d';
const SAMPLE_PATH = process.env.SAMPLE_PATH
  || 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ\\LMZHF673D1.b3d';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE,
  headless: process.env.SKETCH_HEADFUL ? false : true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push('console: ' + m.text()); });

const fail = msg => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = msg => console.log('✓ ' + msg);

const HELPERS = `
window.__xr = {
  cam() { const V = window.__viewer; return V.activeCam || V.camera; },
  rect() { return window.__viewer.renderer.domElement.getBoundingClientRect(); },
  // материал узла (как он отрисован)
  matOf(uid) {
    const V = window.__viewer;
    let mat = null;
    V.modelGroup.traverse(o => {
      const n = o.userData && o.userData.node;
      if (!mat && o.isMesh && n && String(n.uid) === String(uid) && !o.userData.op) mat = o.material;
    });
    if (!mat) return null;
    return {
      opacity: mat.opacity, transparent: !!mat.transparent,
      color: mat.color ? mat.color.getHexString() : null,
    };
  },
  // мировой шар меша
  sphere(o) {
    if (!o.geometry) return null;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const bs = o.geometry.boundingSphere;
    if (!bs) return null;
    const c = bs.center.clone().applyMatrix4(o.matrixWorld);
    const s = o.matrixWorld.getMaxScaleOnAxis();
    return { center: c, radius: bs.radius * s };
  },
  // экранная проекция шара (координаты окна)
  project(sp) {
    const cam = this.cam();
    const r = this.rect();
    const c = sp.center.clone().project(cam);
    const right = new (cam.position.constructor)(1, 0, 0).applyQuaternion(cam.quaternion);
    const p2 = sp.center.clone().add(right.multiplyScalar(sp.radius)).project(cam);
    return {
      x: r.left + (c.x + 1) / 2 * r.width,
      y: r.top + (1 - c.y) / 2 * r.height,
      r: Math.abs((p2.x - c.x) / 2 * r.width),
    };
  },
  // глубина узла вдоль направления взгляда (как в src/xray.js → depthOf)
  depthOf(center) {
    const cam = this.cam();
    const m = cam.matrixWorld.elements;
    let dx = -m[8], dy = -m[9], dz = -m[10];
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l; dy /= l; dz /= l;
    return (center.x - cam.position.x) * dx + (center.y - cam.position.y) * dy + (center.z - cam.position.z) * dz;
  },
  // список видимых мешей с проекцией и глубиной
  meshes() {
    const V = window.__viewer;
    const out = [];
    V.modelGroup.traverse(o => {
      if (!o.isMesh || o.visible === false || o.userData.op) return;
      const n = o.userData && o.userData.node;
      if (!n) return;
      const sp = this.sphere(o);
      if (!sp || sp.radius <= 0) return;
      out.push({ uid: String(n.uid), name: (n.name || '').slice(0, 20), obj: o,
        p: this.project(sp), depth: this.depthOf(sp.center) });
    });
    return out;
  },
  // предки узла (группы: блок, анимация, короб) — они ДЕРЖАТ узел, а не закрывают его
  ancestorsOf(uid) {
    const V = window.__viewer;
    const set = new Set();
    const walk = (n, path) => {
      for (const c of n.children || []) {
        if (String(c.uid) === String(uid)) { for (const p of path) set.add(String(p)); return true; }
        if (walk(c, path.concat([c.uid]))) return true;
      }
      return false;
    };
    walk(V.model.root, []);
    return set;
  },
  // перекрыватели узла: ближе по взгляду и пересекаются по проекции
  occludersOf(uid) {
    const list = this.meshes();
    const A = list.find(m => m.uid === String(uid));
    if (!A) return [];
    const anc = this.ancestorsOf(uid);
    return list.filter(C => {
      if (C.uid === String(uid) || anc.has(C.uid)) return false;
      if (C.depth >= A.depth) return false;
      const d = Math.hypot(A.p.x - C.p.x, A.p.y - C.p.y);
      return d < A.p.r + C.p.r;
    }).map(C => ({ uid: C.uid, name: C.name }));
  },
  // скрыть/показать узел (и его объект в сцене)
  setVis(uid, vis) {
    const V = window.__viewer;
    V.modelGroup.traverse(o => {
      const n = o.userData && o.userData.node;
      if (!n || String(n.uid) !== String(uid)) return;
      n.visible = vis ? 1 : 0;
      o.visible = !!vis;
    });
  },
  // показать всё
  showAll() {
    const V = window.__viewer;
    V.modelGroup.traverse(o => {
      const n = o.userData && o.userData.node;
      if (!n) return;
      n.visible = 1;
      o.visible = true;
    });
  },
  // включить/выключить линии меша узла ('dash' — пунктир скрытых, 'solid' — сплошные)
  setEdgeVis(uid, which, vis) {
    const V = window.__viewer;
    let mesh = null;
    V.modelGroup.traverse(o => {
      const n = o.userData && o.userData.node;
      if (!mesh && o.isMesh && n && String(n.uid) === String(uid) && o.userData.edges) mesh = o;
    });
    if (!mesh) return false;
    const target = which === 'dash' ? mesh.userData.edgesDash : mesh.userData.edges;
    if (!target) return false;
    target.visible = !!vis;
    return true;
  },
  state() {
    const V = window.__viewer;
    const F = V.xrayFacets;
    const meshes = [];
    V.modelGroup.traverse(o => {
      const n = o.userData && o.userData.node;
      if (!o.isMesh || !n || o.visible === false) return;
      meshes.push({ uid: String(n.uid), name: (n.name || '').slice(0, 18) });
    });
    return { visible: meshes, dirty: F && F.dirty };
  },
};
`;
await page.addInitScript(HELPERS);
await page.goto(URL0, { waitUntil: 'load' });
await page.evaluate(HELPERS);
await page.setInputFiles('#file', SAMPLE_PATH);
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
console.log('· модель загружена:', SAMPLE);
await page.waitForTimeout(2500);

// ── рентген ───────────────────────────────────────────────────────────────────
await page.evaluate(() => window.__viewer.setMode('xray'));
await page.waitForTimeout(1200);

// ── выбрать панель A: ту, у которой больше всего перекрывателей ─────────────
const A = await page.evaluate(() => {
  const V = window.__viewer;
  const list = window.__xr.meshes();
  let best = null;
  for (const m of list) {
    const occ = window.__xr.occludersOf(m.uid);
    if (!occ.length) continue;
    if (!best || occ.length > best.n) best = { uid: m.uid, name: m.name, n: occ.length };
  }
  return best;
});
if (!A) {
  console.log('· нет перекрытых панелей — сценарий не проверяем');
  await browser.close();
  process.exit(0);
}
console.log('· панель A =', A.uid, '«' + A.name + '» · перекрывателей:', A.n);

const rowA = '#tree li.tnode[data-uid="' + A.uid + '"] > .trow .tlabel';
if (!await page.$(rowA)) {
  console.log('· узел A не виден в дереве — сценарий не проверяем');
  await browser.close();
  process.exit(0);
}
await page.evaluate(sel => {
  const el = document.querySelector(sel);
  if (el) el.click();
}, rowA);
await page.waitForTimeout(1200);
await page.evaluate(() => { document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; }); });
await page.waitForTimeout(400);

// ── 1. A перекрыта: рёбра пунктирные, материал «скрытый» ────────────────────
const shot = async () => page.screenshot({ type: 'png' });
const edgeVisible = async (uid, which) => {
  const has = await page.evaluate(([u, w]) => window.__xr.setEdgeVis(u, w, false), [uid, which]);
  if (!has) return null;
  const off = await shot();
  await page.evaluate(([u, w]) => window.__xr.setEdgeVis(u, w, true), [uid, which]);
  const on = await shot();
  return Buffer.compare(off, on) !== 0;   // true — линия даёт вклад в картинку
};

const matA1 = await page.evaluate(u => window.__xr.matOf(u), A.uid);
console.log('· A (перекрыта):', JSON.stringify(matA1));
if (!matA1) { fail('не найден материал узла A'); await browser.close(); process.exit(1); }
if (matA1.opacity > 0.25) {
  fail('перекрытый узел A не помечен как скрытый (opacity ' + matA1.opacity + ' > 0.25)');
} else {
  ok('перекрытый узел A помечен скрытым (opacity ' + matA1.opacity.toFixed(2) + ')');
}
const dashCovered = await edgeVisible(A.uid, 'dash');
const solidCovered = await edgeVisible(A.uid, 'solid');
console.log('· рёбра A (перекрыта): сплошные видны =', solidCovered, '· пунктир скрытых виден =', dashCovered);
if (solidCovered) {
  console.log('  · (сплошные рёбра A частично видны — объект выглядывает из-под перекрывателя)');
} else {
  ok('перекрытая панель полностью закрыта: её сплошные рёбра не видны');
}

// ── 2. убрать ВСЕ перекрывающие A объекты ───────────────────────────────────
const occ = await page.evaluate(u => window.__xr.occludersOf(u), A.uid);
console.log('· перекрыватели:', occ.map(o => o.uid + ' «' + o.name + '»').join(', '));
for (const o of occ) await page.evaluate(u => window.__xr.setVis(u, false), o.uid);
await page.waitForTimeout(1500);
console.log('· осталось видимым:', JSON.stringify((await page.evaluate(() => window.__xr.state())).visible));

const matA2 = await page.evaluate(u => window.__xr.matOf(u), A.uid);
console.log('· A (после снятия перекрытия):', JSON.stringify(matA2));
if (!matA2) fail('узел A исчез из сцены после снятия перекрытия');
else if (matA2.opacity < 0.5) {
  fail('после снятия перекрытия грани A остались скрытыми (opacity ' + matA2.opacity + ')');
} else {
  ok('после снятия перекрытия грани A проявились (opacity ' + matA2.opacity.toFixed(2) + ')');
}

const dashFree = await edgeVisible(A.uid, 'dash');
const solidFree = await edgeVisible(A.uid, 'solid');
console.log('· рёбра A (без перекрытия): сплошные видны =', solidFree, '· пунктир скрытых виден =', dashFree);
if (!solidFree) fail('после снятия перекрытия сплошные рёбра A не рисуются — грани не проявились');
else ok('после снятия перекрытия грани A проявились: сплошные рёбра видны');

// ── 3. вернуть перекрыватели ⇒ A снова скрыта ────────────────────────────────
for (const o of occ) await page.evaluate(u => window.__xr.setVis(u, true), o.uid);
await page.waitForTimeout(1500);
const matA3 = await page.evaluate(u => window.__xr.matOf(u), A.uid);
if (matA3 && matA3.opacity <= 0.25) ok('перекрыватели возвращены ⇒ A снова скрыта (opacity ' + matA3.opacity.toFixed(2) + ')');
else fail('после возврата перекрывателей узел A не вернулся в «скрытое» состояние (' + (matA3 && matA3.opacity) + ')');

await page.evaluate(() => window.__xr.showAll());
await page.waitForTimeout(600);

if (errors.length) {
  console.log('· ошибки страницы:');
  for (const e of errors.slice(0, 10)) console.log('   ' + e);
}
await browser.close();
console.log(process.exitCode ? '✗ ПРОВАЛ' : '✓ ОК');
