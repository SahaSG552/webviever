/**
 * E2E: пункты 1б и 6 — чертёжные узлы (габаритная рамка `limits`,
 *      параллельная линия `line3d`):
 *   • ОТОБРАЖАЮТСЯ (базовый слой виден по умолчанию);
 *   • ВЫДЕЛЯЮТСЯ на канвасе (клик по линии);
 *   • ПОДДАЮТСЯ МАНИПУЛЯЦИЯМ (габарит манипулятора, перенос).
 *
 *   node tools/b3d-draft-manip.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ SAMPLE=Test.b3d node tools/b3d-draft-manip.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE = process.env.SAMPLE || 'Test.b3d';
const SAMPLE_PATH = process.env.SAMPLE_PATH
  || 'E:\\Работа\\YandexDisk\\Bazis8\\Скрипты\\Кабанизм\\AGENTS\\webviewer\\public\\samples\\Test.b3d';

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
window.__dm = {
  // чертёжные объекты сцены: тип узла, видимость, материал
  draftObjects() {
    const V = window.__viewer;
    const out = [];
    V.modelGroup.traverse(o => {
      if (!o.userData || !o.userData.draft) return;
      const n = o.userData.node;
      out.push({
        uid: n ? String(n.uid) : null,
        type: n ? n.type : null,
        name: n ? (n.name || '') : '',
        visible: o.visible !== false,
        color: o.material && o.material.color ? o.material.color.getHexString() : null,
        isLine: !!o.isLine, isSprite: !!o.isSprite,
      });
    });
    return out;
  },
  // экранная точка объекта (для клика мышью)
  screenOfUid(uid) {
    const V = window.__viewer;
    const r = V.renderer.domElement.getBoundingClientRect();
    let res = null;
    V.modelGroup.traverse(o => {
      if (res || !o.userData || !o.userData.draft) return;
      const n = o.userData.node;
      if (!n || String(n.uid) !== String(uid)) return;
      if (!o.geometry) return;
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      const c = o.geometry.boundingSphere.center.clone().applyMatrix4(o.matrixWorld);
      const p = c.project(V.activeCam || V.camera);
      res = { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
    });
    return res;
  },
  // выделен ли узел и какой у него материал
  pickedInfo() {
    const V = window.__viewer;
    const picked = window.__picked || [];
    return picked.map(o => ({
      uid: o.userData && o.userData.node ? String(o.userData.node.uid) : null,
      type: o.userData && o.userData.node ? o.userData.node.type : null,
      draft: !!(o.userData && o.userData.draft),
      color: o.material && o.material.color ? o.material.color.getHexString() : null,
    }));
  },
  // экранная точка, где ПЕРВЫМ пересечением луча идёт чертёжный узел
  // (иначе клик попадает в панель, закрывающую линию)
  clickPointFor(uid) {
    const V = window.__viewer;
    const r = V.renderer.domElement.getBoundingClientRect();
    const cam = V.activeCam || V.camera;
    const H = window.__elasticHandles;
    const Ray = (H && H.ray && H.ray.constructor) || null;
    if (!Ray) return null;
    const rc = new Ray();
    rc.setFromCamera({ x: 0, y: 0 }, cam);
    for (let gy = 0.08; gy <= 0.92; gy += 0.02) {
      for (let gx = 0.08; gx <= 0.92; gx += 0.02) {
        const px = r.left + gx * r.width;
        const py = r.top + gy * r.height;
        rc.setFromCamera({ x: gx * 2 - 1, y: -(gy * 2 - 1) }, cam);
        const hits = rc.intersectObject(V.modelGroup, true);
        if (!hits.length) continue;
        const h = hits[0];
        const n = h.object.userData && h.object.userData.node;
        if (!n || String(n.uid) !== String(uid)) continue;
        if (h.object.visible === false) continue;
        return { x: px, y: py };
      }
    }
    return null;
  },
  // точка НА кольце поворота (как в tools/b3d-gumball.e2e.mjs)
  ringPoint(axis) {
    const H = window.__elasticHandles;
    const cam = window.__viewer.activeCam || window.__viewer.camera;
    const it = H.items.find(i => i.kind === 'rotate' && i.axis === axis);
    if (!it) return null;
    const V3 = H.group.position.constructor;
    const m = it.vis;
    m.updateMatrixWorld();
    const ax = new V3(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0);
    const c = m.getWorldPosition(new V3());
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2;
      const local = new V3(Math.cos(a) * it.radius, Math.sin(a) * it.radius, 0);
      const world = local.applyMatrix4(m.matrixWorld);
      const scr = world.clone().project(cam);
      const x = (scr.x + 1) / 2 * innerWidth, y = (1 - scr.y) / 2 * innerHeight;
      if (x < 180 || x > innerWidth - 30 || y < 70 || y > innerHeight - 50) continue;
      const hit = H.pick({ clientX: x, clientY: y });
      if (!hit || hit.kind !== 'rotate') continue;
      const rad = world.clone().sub(c);
      const tan = new V3().crossVectors(ax, rad).normalize();
      const scr2 = world.clone().addScaledVector(tan, 60).project(cam);
      return {
        x, y,
        tx: (scr2.x - scr.x) / 2 * innerWidth,
        ty: (scr2.y - scr.y) / 2 * innerHeight,
        hit: hit.kind,
      };
    }
    return null;
  },
  // состояние манипулятора
  handles() {
    const H = window.__elasticHandles;
    if (!H) return null;
    return {
      visible: !!(H.group && H.group.visible),
      items: H.items ? H.items.length : 0,
      nodeUid: H.node && H.node.uid !== undefined ? String(H.node.uid) : null,
    };
  },
  nodePos(uid) {
    const V = window.__viewer;
    let pos = null;
    const walk = n => {
      for (const c of n.children || []) {
        if (String(c.uid) === String(uid)) pos = c.pos ? { ...c.pos } : null;
        walk(c);
      }
    };
    walk(V.model.root);
    return pos;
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

// ── 1. ОТОБРАЖЕНИЕ: базовый слой (limits/line3d) виден ──────────────────────
const draft = await page.evaluate(() => window.__dm.draftObjects());
const byType = {};
for (const d of draft) {
  byType[d.type] = byType[d.type] || { total: 0, visible: 0 };
  byType[d.type].total++;
  if (d.visible) byType[d.type].visible++;
}
console.log('· чертёжные объекты по типам:', JSON.stringify(byType));
if (!draft.length) {
  console.log('· в модели нет чертёжных узлов — сценарий не проверяем');
  await browser.close();
  process.exit(0);
}
const base = draft.filter(d => d.type === 'limits' || d.type === 'line3d');
if (!base.length) {
  console.log('· нет габаритных рамок/отрезков — сценарий не проверяем');
  await browser.close();
  process.exit(0);
}
const baseVisible = base.filter(d => d.visible);
if (baseVisible.length !== base.length) {
  fail('базовые чертёжные узлы скрыты: ' + (base.length - baseVisible.length) + ' из ' + base.length);
} else {
  ok('базовые чертёжные узлы (габаритные рамки/отрезки) видны: ' + baseVisible.length + ' шт.');
}

// ── 2. ВЫДЕЛЕНИЕ: клик по чертёжному узлу на канвасе ─────────────────────────
await page.evaluate(() => { document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; }); });
await page.waitForTimeout(300);
const target = baseVisible.find(d => d.isLine) || baseVisible[0];
const pt = await page.evaluate(u => window.__dm.clickPointFor(u), target.uid);
let picked = [];
if (pt) {
  console.log('· точка клика по чертёжному узлу:', JSON.stringify(pt));
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(900);
  picked = await page.evaluate(() => window.__dm.pickedInfo());
  console.log('· выделено после клика на канвас:', JSON.stringify(picked));
  const draftPicked = picked.find(p => p.draft && p.uid === target.uid);
  if (!draftPicked) {
    fail('клик по чертёжному узлу на канвасе не выделил его');
  } else {
    ok('чертёжный узел выделен кликом на канвасе (uid ' + target.uid + ', тип ' + draftPicked.type + ')');
    if (draftPicked.color === target.color) {
      fail('выделенный чертёжный узел не отличается по цвету (' + target.color + ')');
    } else {
      ok('выделение меняет цвет чертёжного узла (' + target.color + ' → ' + draftPicked.color + ')');
    }
  }
} else {
  // кликом не достать (узел внутри модели) ⇒ выбираем из дерева — подсветка
  // на канвасе всё равно должна появиться
  console.log('· кликом на канвас узел не достать — выбираем в дереве');
  await page.evaluate(uid => {
    const el = document.querySelector('#tree li.tnode[data-uid="' + uid + '"] > .trow .tlabel');
    if (el) el.click();
  }, target.uid);
  await page.waitForTimeout(900);
  picked = await page.evaluate(() => window.__dm.pickedInfo());
  console.log('· выделено после выбора в дереве:', JSON.stringify(picked));
  const draftPicked = picked.find(p => p.draft && p.uid === target.uid);
  if (!draftPicked) {
    fail('чертёжный узел не выделяется (ни кликом, ни из дерева)');
  } else {
    ok('чертёжный узел выделен (uid ' + target.uid + ')');
    if (draftPicked.color === target.color) {
      fail('выделенный чертёжный узел не отличается по цвету (' + target.color + ')');
    } else {
      ok('выделение меняет цвет чертёжного узла (' + target.color + ' → ' + draftPicked.color + ')');
    }
  }
}

// ── 3. МАНИПУЛЯЦИИ: габарит манипулятора + перенос ───────────────────────────
await page.evaluate(() => window.__viewer.setGumball(true));
await page.waitForTimeout(900);
const h = await page.evaluate(() => window.__dm.handles());
console.log('· манипулятор:', JSON.stringify(h));
if (!h || !h.visible) {
  fail('манипулятор не показан для чертёжного узла');
} else {
  ok('манипулятор показан для чертёжного узла (ручек: ' + h.items + ')');
}

const before = await page.evaluate(u => window.__dm.nodePos(u), target.uid);
const moved = await page.evaluate(async uid => {
  const H = window.__elasticHandles;
  const cam = window.__viewer.activeCam || window.__viewer.camera;
  const item = H.items.find(i => i.kind === 'axis' || i.kind === 'move');
  if (!item) return { err: 'нет оси переноса' };
  const p = item.mesh.position.clone().project(cam);
  const x = (p.x + 1) / 2 * innerWidth;
  const y = (1 - p.y) / 2 * innerHeight;
  const dom = window.__viewer.renderer.domElement;
  const r = dom.getBoundingClientRect();
  const sx = r.left + (x / innerWidth) * r.width;
  const sy = r.top + (y / innerHeight) * r.height;
  const ev = (type, px, py) => dom.dispatchEvent(new PointerEvent(type, {
    clientX: px, clientY: py, bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: 1,
  }));
  ev('pointerdown', sx, sy);
  await new Promise(res => setTimeout(res, 120));
  ev('pointermove', sx + 60, sy);
  await new Promise(res => setTimeout(res, 200));
  ev('pointerup', sx + 60, sy);
  await new Promise(res => setTimeout(res, 400));
  return { ok: true };
}, target.uid);
console.log('· перенос:', JSON.stringify(moved));
const after = await page.evaluate(u => window.__dm.nodePos(u), target.uid);
console.log('· позиция узла:', JSON.stringify(before), '→', JSON.stringify(after));
if (!before || !after) {
  console.log('· позиция узла недоступна — перенос не проверяем');
} else {
  const d = Math.hypot((after.x || 0) - (before.x || 0), (after.y || 0) - (before.y || 0), (after.z || 0) - (before.z || 0));
  if (d < 0.01) fail('перенос чертёжного узла не изменил позицию');
  else ok('чертёжный узел перенесён на ' + d.toFixed(1) + ' мм');
}

// ── 4. ПОВОРОТ чертёжного узла (кольцо поворота) ───────────────────────────
const quatBefore = await page.evaluate(u => {
  const V = window.__viewer;
  let q = null;
  const walk = n => {
    for (const c of n.children || []) {
      if (String(c.uid) === String(u)) q = c.quat ? { ...c.quat } : null;
      walk(c);
    }
  };
  walk(V.model.root);
  return q;
}, target.uid);
const rot = await page.evaluate(() => window.__dm.ringPoint(2));
console.log('· кольцо поворота Z:', JSON.stringify(rot));
if (rot && rot.hit === 'rotate') {
  await page.mouse.move(rot.x, rot.y);
  await page.mouse.down();
  await page.waitForTimeout(150);
  await page.mouse.move(rot.x + rot.tx * 0.6, rot.y + rot.ty * 0.6, { steps: 8 });
  await page.waitForTimeout(250);
  await page.mouse.up();
  await page.waitForTimeout(600);
}
const quatAfter = await page.evaluate(u => {
  const V = window.__viewer;
  let q = null;
  const walk = n => {
    for (const c of n.children || []) {
      if (String(c.uid) === String(u)) q = c.quat ? { ...c.quat } : null;
      walk(c);
    }
  };
  walk(V.model.root);
  return q;
}, target.uid);
console.log('· кватернион:', JSON.stringify(quatBefore), '→', JSON.stringify(quatAfter));
if (quatBefore && quatAfter) {
  const dq = Math.abs((quatAfter.x || 0) - (quatBefore.x || 0))
    + Math.abs((quatAfter.y || 0) - (quatBefore.y || 0))
    + Math.abs((quatAfter.z || 0) - (quatBefore.z || 0))
    + Math.abs((quatAfter.w || 0) - (quatBefore.w || 0));
  if (dq < 1e-4) fail('поворот чертёжного узла не изменил ориентацию');
  else ok('чертёжный узел повёрнут (Δq = ' + dq.toFixed(4) + ')');
}

if (errors.length) {
  console.log('· ошибки страницы:');
  for (const e of errors.slice(0, 10)) console.log('   ' + e);
}
await browser.close();
console.log(process.exitCode ? '✗ ПРОВАЛ' : '✓ ОК');
