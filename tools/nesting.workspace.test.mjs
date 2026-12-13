// tools/nesting.workspace.test.mjs — full-screen nesting workspace render
// in linkedom (src/nesting/workspace.js): stages, unconfigured material,
// group assignment, state kept across close/reopen. ASCII-only on purpose.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';

const { window } = parseHTML('<!doctype html><html><head></head><body></body></html>');
globalThis.window = window;
globalThis.document = window.document;
globalThis.Event = window.Event;
globalThis.KeyboardEvent = window.KeyboardEvent;
globalThis.localStorage = {
  _m: new Map(),
  getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
  setItem(k, v) { this._m.set(k, String(v)); },
};
globalThis.addEventListener = window.addEventListener.bind(window);
globalThis.removeEventListener = window.removeEventListener.bind(window);

function rectPart(o = {}) {
  const w = 600;
  const h = 400;
  return {
    part_id: 'P1', pos: 1, desig: 'D1', name: 'Side', qty: 2, thickness: 16,
    material: 'LDSP White', matArt: 'U708', tex: 2, grain: 'vertical', rotation_allow: 180,
    size: { w, h }, blank: { blankW: w, blankH: h },
    contours: [{ outer: [[0, 0], [w, 0], [w, h], [0, h]], holes: [] }],
    contour: { elems: [] },
    holes: [], area: w * h, ...o,
  };
}

test('workspace: parts -> materials without group -> group -> state kept', async () => {
  const wsmod = await import('../src/nesting/workspace.js');
  const { openNestingWorkspace, closeNestingWorkspace, NESTING_STAGES, nextStage, prevStage } = wsmod;
  assert.equal(NESTING_STAGES.length, 4);
  assert.equal(nextStage(0), 1);
  assert.equal(nextStage(3), 3);
  assert.equal(prevStage(0), 0);

  const parts = [
    rectPart(),
    rectPart({ part_id: 'P2', pos: 2, name: 'Top', matArt: '', material: 'Oak plain', tex: 0, grain: 'default', rotation_allow: 90 }),
  ];
  const ws = openNestingWorkspace({ parts });
  const root = ws.state.rootEl;
  assert.ok(root, 'overlay mounted');
  assert.equal(root.hidden, false);

  // stage 1: parts table from the (seeded) model, DXF file source disabled
  let text = root.textContent;
  assert.match(text, /Side/);
  assert.match(text, /LDSP White/);
  const fileBtn = [...root.querySelectorAll('button')].find((b) => /DXF/.test(b.textContent));
  assert.ok(fileBtn && fileBtn.disabled, 'DXF file source is a disabled placeholder this phase');

  // stage 2: both materials visible as unconfigured (no group yet)
  ws.state.stage = 1;
  ws.render();
  text = root.textContent;
  assert.ok([...root.querySelectorAll('[data-mat]')].every((c) => c.className.includes('unconfigured')),
    'materials without a group render as unconfigured');
  assert.match(text, /LDSP White/);
  assert.match(text, /Oak plain/);

  // create a group and assign the LDSP material (fallback select path)
  const { materialKeyOf } = await import('../src/nesting/material-params.js');
  const g = ws.state.groupsStore.createGroup('LDSP 16', { sheets: [{ w: 2000, h: 1000 }] });
  ws.state.groupsStore.assign(materialKeyOf(parts[0]), g.id);
  ws.render();
  text = root.textContent;
  assert.match(text, /LDSP 16/);
  // the unassigned Oak material is still flagged unconfigured
  const oakCard = [...root.querySelectorAll('[data-mat]')]
    .find((c) => c.dataset.mat === materialKeyOf(parts[1]));
  assert.ok(oakCard.className.includes('unconfigured'), 'material without group stays unconfigured');

  // stage 3: server fields gone, race button builds per-material cards in browser
  ws.state.stage = 2;
  ws.render();
  assert.equal(root.querySelector('[data-server-url]'), null, 'no server URL field');
  assert.equal(root.querySelector('[data-time-limit]'), null, 'no server budget field');
  assert.equal(root.querySelector('[data-calc-server]'), null, 'no server calculate button');
  ws.state.checkedGroups.add(g.id); // tick the group checkbox like a user would
  const calcBtn = root.querySelector('[data-calc-race]');
  assert.ok(calcBtn, 'single browser race button');
  calcBtn.click();
  text = root.textContent;
  assert.match(text, /листов: \d+/, 'postprocessor section shows sheet count');
  assert.ok(root.querySelector('[data-post-section]'), 'per-postprocessor section rendered');
  assert.ok(root.querySelector('[data-sheet-svg]'), 'cut card canvas rendered');
  assert.ok(ws.state.result && ws.state.result.sheets.length >= 1, 'browser result sheets');
  assert.equal(ws.state.result.source, 'browser');

  // Filato post: saw UI on stage 2 and bazis routing on stage 3 (not the strategy race)
  ws.state.groupsStore.updateGroup(g.id, { postprocessors: ['filato_csv'] });
  ws.state.stage = 1;
  ws.render();
  assert.equal(root.querySelectorAll('[data-shop-crit]').length, 7, 'shop criteria places rendered on stage 2');
  assert.ok(root.querySelector('[data-shop-saw-num="maxStripLen"]'), 'shop saw limit inputs rendered');
  assert.ok(root.querySelector('[data-shop-tpl="filato_csv"]'), 'per-post settings rendered in shop section');
  ws.state.stage = 2;
  ws.render();
  root.querySelector('[data-calc-race]').click();
  const entry = [...ws.state.resultByMaterial.values()][0];
  assert.equal(entry.variants[0].postId, 'filato_csv');
  assert.equal(entry.variants[0].strategy, 'bazis', 'filato post nests with the bazis saw solver');
  assert.match(root.textContent, /стратегия bazis/, 'report names the bazis strategy');
  ws.state.stage = 1;
  ws.render();

  // close + reopen: stage and assignments survive (module state, not storage)
  closeNestingWorkspace();
  assert.equal(root.hidden, true);
  openNestingWorkspace({ parts });
  assert.equal(root.hidden, false);
  assert.equal(ws.state.stage, 1);
  assert.match(root.textContent, /LDSP 16/);
});
