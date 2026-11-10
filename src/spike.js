// spike.js — BREP-дуэль: smlibwasm vs replicad на тестовой панели
// Панель 500×300×16, скруглённый угол R50, сквозное Ø8, глухое Ø5×12, паз 100×4×6
// Эталон объёма: 2387976.1 мм³ (аналитически)

const W = 500, H = 300, T = 16, R = 50;
const REF_VOLUME = 2387976.1;

const outEl = document.getElementById('out');
const lines = [];
function log(cls, s) { lines.push(s); outEl.textContent = lines.join('\n'); console.log(s); }
function fmt(v, d = 1) { return Number(v).toFixed(d); }

// дуга: центр (W-R, R), от (W-R,0) до (W,R); mid при -45°
const ARC_C = { x: W - R, y: R };
const MID = { x: ARC_C.x + R * Math.cos(-Math.PI / 4), y: ARC_C.y + R * Math.sin(-Math.PI / 4) };

const HOLE_T = { x: 100, y: 150 };   // сквозное Ø8
const HOLE_B = { x: 400, y: 150 };   // глухое Ø5×12 (со стороны z=0... наоборот: z 0..12)
const GROOVE = { x: 250, y: 100 };   // паз 100×4×6

async function main() {
  const results = {};

  // ============ smlibwasm ============
  try {
    const t0 = performance.now();
    const S = await import('@classcad/smlibwasm');
    const tInit = performance.now() - t0;

    const t1 = performance.now();
    const wire = new S.Wire([
      S.Line([0, 0], [W - R, 0]),
      S.ThreePointArc([W - R, 0], [MID.x, MID.y], [W, R]),
      S.Line([W, R], [W, H]),
      S.Line([W, H], [0, H]),
      S.Line([0, H], [0, 0])
    ]).close();
    let panel = S.extrude(S.makeFace(wire), T);
    const tBase = performance.now() - t1;

    const t2 = performance.now();
    panel = panel.cut(S.Cylinder(4, 40).moved(S.Pos(HOLE_T.x, HOLE_T.y, 0)));   // сквозное
    panel = panel.cut(S.Cylinder(2.5, 12).moved(S.Pos(HOLE_B.x, HOLE_B.y, 6))); // глухое
    panel = panel.cut(S.extrude(S.Slot(100, 4), 6).moved(S.Pos(GROOVE.x, GROOVE.y, 0))); // паз
    const tBool = performance.now() - t2;

    const t3 = performance.now();
    const mesh = panel.mesh(0.1);
    const tMesh = performance.now() - t3;

    const t4 = performance.now();
    const step = S.toStep(panel);
    const tStep = performance.now() - t4;

    results.smlibwasm = {
      init: tInit, base: tBase, bool: tBool, mesh: tMesh, step: tStep,
      tris: mesh.triangles.length / 3, verts: mesh.vertices.length / 3,
      volume: panel.volume, valid: panel.isValid(), stepKB: step.length / 1024, stepStr: step
    };
  } catch (e) { results.smlibwasm = { error: e.message + '\n' + (e.stack || '') }; }

  // ============ replicad ============
  try {
    const t0 = performance.now();
    const rep = await import('replicad');
    const ocf = await import('replicad-opencascadejs');
    rep.setOC(await ocf.default());
    const tInit = performance.now() - t0;

    const t1 = performance.now();
    let panel = new rep.Sketcher('XY')
      .lineTo([W - R, 0])
      .threePointsArcTo([W, R], [MID.x, MID.y])
      .lineTo([W, H])
      .lineTo([0, H])
      .close()
      .extrude(T);
    const tBase = performance.now() - t1;

    const t2 = performance.now();
    panel = panel.cut(rep.makeCylinder(4, 40).translate([HOLE_T.x, HOLE_T.y, 0]));
    panel = panel.cut(rep.makeCylinder(2.5, 12).translate([HOLE_B.x, HOLE_B.y, 0]));
    panel = panel.cut(rep.drawRoundedRectangle(100, 4).sketchOnPlane('XY').extrude(6).translate([GROOVE.x, GROOVE.y, 0]));
    const tBool = performance.now() - t2;

    const t3 = performance.now();
    const mesh = panel.mesh({ tolerance: 0.1 });
    const tMesh = performance.now() - t3;

    const t4 = performance.now();
    let step = rep.exportSTEP([{ shape: panel, name: 'test-panel' }]);
    if (step && step.then) step = await step;
    if (step instanceof Blob) step = await step.text();
    const tStep = performance.now() - t4;

    results.replicad = {
      init: tInit, base: tBase, bool: tBool, mesh: tMesh, step: tStep,
      tris: mesh.triangles.length / 3, verts: mesh.vertices.length / 3,
      volume: rep.measureVolume(panel), valid: (typeof panel.isValid === 'function') ? panel.isValid() : null, stepKB: step.length / 1024, stepStr: step
    };
  } catch (e) { results.replicad = { error: e.message + '\n' + (e.stack || '') }; }

  // ============ отчёт ============
  const rep = [];
  rep.push('=== BREP-дуэль: панель 500x300x16, R50, сквозное D8, глухое D5x12, паз 100x4x6 ===');
  rep.push('эталон объёма: ' + fmt(REF_VOLUME) + ' mm3');
  rep.push('');
  for (const k of Object.keys(results)) {
    const r = results[k];
    rep.push('--- ' + k + ' ---');
    if (r.error) { rep.push('ОШИБКА: ' + r.error); rep.push(''); continue; }
    rep.push('init(ядро):  ' + fmt(r.init) + ' ms');
    rep.push('базовая:     ' + fmt(r.base) + ' ms');
    rep.push('булевы (3):  ' + fmt(r.bool) + ' ms');
    rep.push('mesh:        ' + fmt(r.mesh) + ' ms  (' + r.tris + ' треугольников, ' + r.verts + ' верш.)');
    rep.push('STEP:        ' + fmt(r.step) + ' ms  (' + fmt(r.stepKB) + ' KB)');
    rep.push('объём:       ' + fmt(r.volume) + ' mm3  (дельта: ' + fmt(r.volume - REF_VOLUME, 2) + ')');
    rep.push('валидность:  ' + (r.valid === null ? 'n/a' : (r.valid ? 'OK' : 'FAIL')));
    rep.push('');
  }
  outEl.textContent = rep.join('\n');
  window.__spike = results;
  console.log('SPIKE DONE', JSON.stringify(results, (k, v) => k === 'stepStr' ? undefined : v));
}

main().catch(e => {
  outEl.textContent = 'FATAL: ' + e.message + '\n' + (e.stack || '');
});
