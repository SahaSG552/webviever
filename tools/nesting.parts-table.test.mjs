// tools/nesting.parts-table.test.mjs - stage-1 parts table logic:
// sorting, filtering, dimension swap (rotate 90), texture override.
// ASCII-only assertions where possible; Russian labels checked via includes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';

import {
  sortPartsList, filterPartsList, applyPartOverrides, partKeyOf,
  loadPartOverrides, savePartOverrides, flipTex, openNestingWorkspace,
  blankForCutType, displayDimsOf,
} from '../src/nesting/workspace.js';
import { materialKeyOf } from '../src/nesting/material-params.js';

const q = { x: 0, y: 0, z: 0, w: 1 };
const rectElems = (w, h) => ([
  { t: 'line', p1: { x: 0, y: 0 }, p2: { x: w, y: 0 } },
  { t: 'line', p1: { x: w, y: 0 }, p2: { x: w, y: h } },
  { t: 'line', p1: { x: w, y: h }, p2: { x: 0, y: h } },
  { t: 'line', p1: { x: 0, y: h }, p2: { x: 0, y: 0 } },
]);

function part(uid, pos, name, mat, w, h, tex = 0) {
  return {
    uid, uids: [String(uid)], pos, desig: 'D' + pos, name, qty: 1,
    thickness: 16, material: mat, matArt: '', tex,
    grain: tex === 1 ? 'horizontal' : tex === 2 ? 'vertical' : 'default',
    rotation_allow: tex === 1 || tex === 2 ? 180 : 90,
    size: { w, h }, blank: { blankW: w, blankH: h },
    contours: [{ outer: [[0, 0], [w, 0], [w, h], [0, h]], holes: [] }],
    contour: { ccw: true, elems: rectElems(w, h) },
    holes: [{ x: 10, y: 20, r: 2.5, depth: 10 }],
  };
}

const parts = () => [
  part(11, 2, 'Side', 'Oak 16', 600, 400, 2),
  part(12, 1, 'Shelf', 'Oak 16', 500, 300, 1),
  part(13, 3, 'Top', 'Walnut 18', 700, 350, 0),
];

test('sort: by pos asc/desc, by width, by name', () => {
  const ps = parts();
  assert.deepEqual(sortPartsList(ps, 'pos', 1).map((p) => p.pos), [1, 2, 3]);
  assert.deepEqual(sortPartsList(ps, 'pos', -1).map((p) => p.pos), [3, 2, 1]);
  assert.deepEqual(sortPartsList(ps, 'w', 1).map((p) => p.pos), [1, 2, 3]);
  assert.deepEqual(sortPartsList(ps, 'name', 1).map((p) => p.name), ['Shelf', 'Side', 'Top']);
});

test('filter: by text across fields and by material key', () => {
  const ps = parts();
  assert.deepEqual(filterPartsList(ps, { text: 'shelf' }).map((p) => p.pos), [1]);
  assert.deepEqual(filterPartsList(ps, { text: 'OAK' }).map((p) => p.pos).sort((a, b) => a - b), [1, 2]);
  const walnut = filterPartsList(ps, { materialKey: materialKeyOf(ps[2]) });
  assert.deepEqual(walnut.map((p) => p.pos), [3]);
  assert.equal(filterPartsList(ps, { text: 'nomatch' }).length, 0);
});

test('flipTex: horizontal <-> vertical swap, others unchanged', () => {
  assert.equal(flipTex(1), 2);
  assert.equal(flipTex(2), 1);
  assert.equal(flipTex(0), 0);
  assert.equal(flipTex(3), 3);
});

test('swapWH: blank and size exchange, contour rotated 90, grain flips', () => {
  const ps = parts();
  const key = partKeyOf(ps[0]);   // Side 600x400 tex=2 (vertical)
  const out = applyPartOverrides(ps, { [key]: { swapWH: true } });
  const swapped = out[0];
  assert.equal(swapped.blank.blankW, 400);
  assert.equal(swapped.blank.blankH, 600);
  assert.equal(swapped.size.w, 400);
  assert.equal(swapped.size.h, 600);
  assert.equal(swapped.tex, 1, 'vertical flipped to horizontal');
  assert.equal(swapped.rotation_allow, 180);
  // every outer point lands inside the swapped bbox
  for (const [x, y] of swapped.contours[0].outer) {
    assert.ok(x >= 0 && x <= 400 && y >= 0 && y <= 600, `point ${x},${y} inside swapped box`);
  }
  // hole rotated too: (10,20) with H=400 -> (380, 10)
  assert.deepEqual([swapped.holes[0].x, swapped.holes[0].y], [380, 10]);
  // original untouched
  assert.equal(ps[0].blank.blankW, 600);
});

test('tex override wins and clears through recompute; overrides persist', () => {
  const ps = parts();
  const key = partKeyOf(ps[1]);
  const out = applyPartOverrides(ps, { [key]: { tex: 2 } });
  assert.equal(out[1].tex, 2);
  assert.equal(out[1].grain, 'vertical');

  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  savePartOverrides(storage, { [key]: { swapWH: true } });
  assert.deepEqual(loadPartOverrides(storage), { [key]: { swapWH: true } });
});

async function makeDom() {
  const LT = String.fromCharCode(60);
  const gt = String.fromCharCode(62);
  const { window } = parseHTML(LT + '!doctype html' + gt + LT + 'html' + gt + LT + 'head' + gt + LT + '/head' + gt + LT + 'body' + gt + LT + '/body' + gt + LT + '/html' + gt);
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
  return window.document;
}

test('displayDimsOf: first dim (height) is always along the grain', () => {
  const mk = (tex) => part(31, 1, 'X', 'Oak 16', 600, 400, tex);
  assert.deepEqual(displayDimsOf(mk(2)), { first: 400, second: 600 }, 'vertical: height = model h');
  assert.deepEqual(displayDimsOf(mk(1)), { first: 600, second: 400 }, 'horizontal: height = model w (dims swap places)');
  assert.deepEqual(displayDimsOf(mk(0)), { first: 600, second: 400 }, 'no tex: model as-is');
});

test('blankForCutType: finish = exact size, rough = minus edge, null = as-is', () => {
  const p = part(21, 1, 'Side', 'Oak 16', 600, 400, 0);
  p.blank = { blankW: 590, blankH: 390 };
  p.edges = [
    { elem: 0, cutIndex: -1, thick: 2, clip: 1, allow: 1 },   // bottom -> H
    { elem: 1, cutIndex: -1, thick: 2, clip: 1, allow: 1 },   // right  -> W
  ];
  assert.deepEqual(blankForCutType(p, 'finish'), { blankW: 600, blankH: 400 });
  assert.deepEqual(blankForCutType(p, 'rough'), { blankW: 598, blankH: 398 });
  assert.deepEqual(blankForCutType(p, null), { blankW: 590, blankH: 390 });
});

test('workspace stage 2: group lists its materials with remove button and cut-type select', async () => {
  await makeDom();
  const ws = openNestingWorkspace({
    parts: parts().map((p) => ({ ...p })),
    setPartTex: () => {},
  });
  const g = ws.state.groupsStore.createGroup('Main');
  ws.state.groupsStore.assign(materialKeyOf(parts()[0]), g.id);
  ws.state.stage = 1;
  ws.render();
  const root = ws.state.rootEl;
  let card = root.querySelector(`[data-group-card="${g.id}"]`);
  assert.ok(card, 'group card rendered');
  // groups are collapsed by default: header with count only, body hidden
  assert.equal(card.querySelector('[data-grp-toggle]').getAttribute('aria-expanded'), 'false', 'group collapsed by default');
  assert.ok(card.textContent.includes('Материалов: 1'), 'group header shows material count');
  card.querySelector('[data-grp-toggle]').click();
  card = root.querySelector(`[data-group-card="${g.id}"]`);
  assert.ok(card, 'group card after expand');
  const item = card.querySelector('[data-mat]');
  assert.ok(item, 'material listed inside the group');
  assert.equal(item.getAttribute('draggable'), 'true', 'material item is draggable between groups');
  assert.ok(card.querySelector('table.mat-table'), 'group materials rendered as a table');
  assert.ok(card.querySelector('[data-grp-select]'), 'group select checkbox for bulk editor');
  assert.ok(card.querySelector('[data-unassign]'), 'remove-from-group button present');
  assert.ok(card.querySelector('[data-grp-cuttype]'), 'cut type select present');
  assert.ok(card.querySelector('[data-grp-toggle]'), 'collapsible group header present');
  const unconfCard = root.querySelector('[data-drop-unconf]');
  assert.ok(unconfCard.querySelector('[data-create-from-mat]'), 'unconfigured material offers group-from-material');
  assert.ok(unconfCard.querySelector('[data-clone-for]'), 'unconfigured material offers group-by-clone');
  // unconfigured zone holds the other materials, not the assigned one
  const unconf = root.querySelector('[data-drop-unconf]');
  assert.ok(unconf, 'unconfigured drop zone present');
  assert.ok(!unconf.querySelector(`[data-mat="${item.dataset.mat}"]`), 'assigned material not in unconfigured zone');
  // bulk editor lives on stage 2 and appears after selecting a group
  assert.ok(!root.querySelector('[data-bulk2-apply]'), 'bulk editor hidden with no groups selected');
  const grpCb = card.querySelector('[data-grp-select]');
  grpCb.checked = true;
  grpCb.dispatchEvent(new globalThis.document.defaultView.Event('change'));
  assert.ok(root.querySelector('[data-bulk2-apply]'), 'bulk editor appears after group selection');
});

test('workspace stage 1: sortable table with separate dimension columns and tex selects', async () => {
  const doc = await makeDom();
  const texWrites = [];
  const ws = openNestingWorkspace({
    parts: parts().map((p) => ({ ...p, contours: p.contours, contour: p.contour })),
    setPartTex: (uids, tex) => texWrites.push({ uids, tex }),
  });
  assert.ok(ws, 'workspace opened');
  ws.state.stage = 0;
  ws.render();
  const root = ws.state.rootEl;
  assert.ok(root, 'workspace root element exists');
  assert.equal(root.hidden, false, 'workspace visible');
  const text = root.textContent;
  for (const col of ['Высота', 'Ширина', 'Текстура']) {
    assert.ok(text.includes(col), `column ${col} present`);
  }
  assert.ok(!text.includes('Заготовка Д'), 'blank columns removed from the parts table');
  const texSelects = root.querySelectorAll('[data-tex]');
  assert.equal(texSelects.length, 3, 'one tex select per part');
  const sortBtns = root.querySelectorAll('[data-sort]');
  assert.ok(sortBtns.length >= 8, 'sortable headers present');
  assert.ok(root.querySelector('[data-filter-text]'), 'search filter present');
  assert.ok(root.querySelector('[data-filter-material]'), 'material filter present');
  assert.ok(root.querySelector('[data-swap]'), 'swap button present');
  assert.ok(root.querySelector('[data-bulk-tex]'), 'bulk tex control present');
});

test('workspace stage 3: postprocessor -> sheets -> parts chips, collapsed by default', async () => {
  await makeDom();
  const ws = openNestingWorkspace({ parts: parts().map((p) => ({ ...p })), setPartTex: () => {} });
  const key = materialKeyOf(parts()[1]);   // Oak 16
  const mkSheet = (no) => ({
    sheetNo: no, groupKey: key, format: { w: 2070, h: 2780 }, offset: { x: 10, y: 10 },
    wastePct: 12, usedArea: 240000,
    placements: [{ instanceId: 'i1', part_id: 'P1', x: 0, y: 0, w: 600, h: 400, rot: 0, part: { pos: 1, name: 'Shelf', desig: 'D1' } }],
  });
  const variant = (postId, postLabel) => ({
    postId, postLabel, strategy: 'guillotine',
    sheets: [mkSheet(1)], unplaced: [], unplacedInstances: [],
    view: { sheets: [mkSheet(1)], unplaced: [], unplacedInstances: [], source: 'browser' },
  });
  const vFilato = variant('filato_csv', 'Filato');
  vFilato.view.sheets = vFilato.sheets;
  ws.state.resultByMaterial = new Map([[key, {
    variants: [vFilato, variant('selco_xml', 'Selco')],
    sheets: vFilato.sheets, unplaced: [], unplacedInstances: [], view: vFilato.view,
  }]]);
  ws.state.selMaterialKey = key;
  ws.state.result = { source: 'browser', sheets: vFilato.sheets, unplaced: [] };
  ws.state.selVariantByMaterial = { [key]: '' };
  ws.state.selSheetByMaterial = { [key]: 0 };
  ws.state.treeOpen = new Set();
  ws.state.stage = 2;
  ws.render();
  const root = ws.state.rootEl;
  assert.ok(!root.querySelector('[data-mat-sheet]'), 'horizontal sheet chips removed');
  const posts = root.querySelectorAll('[data-tree-posttop]');
  assert.equal(posts.length, 2, 'one top node per postprocessor (Filato + Selco)');
  assert.ok(posts[0].textContent.includes('Filato'), 'Filato is a top node');
  assert.ok(!root.querySelector('[data-tree-sheet]'), 'sheets collapsed by default');
  posts[0].click();
  const sheetBtn = root.querySelector('[data-tree-sheet]');
  assert.ok(sheetBtn, 'sheet chips listed directly after expanding postprocessor');
  assert.ok(sheetBtn.textContent.includes('Лист 1'), 'sheet numbering starts at 1 per material');
  assert.ok(sheetBtn.textContent.includes('2780×2070'), 'sheet format shown as height×width');
  assert.ok(!root.querySelector('[data-tree-part]'), 'parts collapsed by default');
  sheetBtn.click();
  const partsList = root.querySelector('[data-tree-part]');
  assert.ok(partsList, 'part chips expand under the sheet');
  assert.ok(partsList.textContent.includes('Shelf'), 'sheet parts listed as chips');
  assert.ok(root.querySelector('[data-mat-editor]'), 'editor host present for the selected sheet');
  assert.ok(!root.querySelector('.bv-nest-ed .part-item'), 'editor part list hidden (single hierarchy)');
  const svg = root.querySelector('[data-sheet-svg]');
  assert.ok(/2780$/.test(svg.getAttribute('viewBox')), 'common canvas height is the portrait sheet height (Y)');
  const frame = svg.querySelector('.sheet-frame');
  assert.equal(frame.getAttribute('width'), '2070', 'sheet frame width along X, height along Y');
  assert.equal(frame.getAttribute('height'), '2780');
  assert.ok(svg.querySelector('.sheet-frame-sel'), 'selected sheet highlighted on canvas');
  assert.ok(svg.querySelector('[data-view]'), 'pan/zoom view group present');
  assert.ok(root.querySelector('[data-zoom-label]'), 'zoom controls present');
  assert.ok(root.querySelector('[data-zoom-fit]'), 'zoom fit button present');
  ws.state.stage = 0;
  ws.render();
});
