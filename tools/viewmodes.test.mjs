// viewmodes.test.mjs — режимы отображения и своё выделение для каждого (AGENTS.md §29).
import test from 'node:test';
import assert from 'node:assert';
import { VIEW_MODES, MODE_STYLE, styleOf, modeTitle, edgePlan, SEL_EDGE_COLOR } from '../src/viewmodes.js';

test('все пять режимов описаны', () => {
  assert.deepEqual(VIEW_MODES, ['shade', 'edges', 'wire', 'xray', 'tech']);
  for (const m of VIEW_MODES) {
    const st = MODE_STYLE[m];
    assert.ok(st, 'режим ' + m + ' описан');
    assert.ok(st.mesh && st.sel, 'у режима есть стиль объекта и выделения');
    assert.ok(['none', 'visible', 'xray'].includes(st.edges), 'рёбра обычных объектов');
    assert.ok(['none', 'visible', 'xray'].includes(st.selEdges), 'рёбра выделенного');
    assert.ok(st.title, 'название режима');
  }
});

test('стиль выделения РАЗНЫЙ в каждом режиме (главная правка)', () => {
  // рентген: полупрозрачное выделение; каркас: каркасное; заливка: плотное
  assert.equal(MODE_STYLE.shade.sel.transparent, false);
  assert.equal(MODE_STYLE.shade.sel.opacity, 1);
  assert.equal(MODE_STYLE.xray.sel.transparent, true);
  assert.notEqual(MODE_STYLE.xray.sel.opacity, 1);
  assert.equal(MODE_STYLE.wire.sel.wireframe, true);
  assert.equal(MODE_STYLE.edges.sel.wireframe, false);
  // цвета выделения в рентгене и каркасе отличаются от заливки
  assert.notEqual(MODE_STYLE.xray.sel.color, MODE_STYLE.shade.sel.color);
});

test('режим задаёт материал объекта', () => {
  assert.equal(MODE_STYLE.shade.mesh.wireframe, false);
  assert.equal(MODE_STYLE.wire.mesh.wireframe, true);
  assert.equal(MODE_STYLE.xray.mesh.transparent, true);
  assert.equal(MODE_STYLE.xray.mesh.opacity, 0.35);
  assert.equal(MODE_STYLE.xray.mesh.depthWrite, false);
  assert.equal(MODE_STYLE.shade.mesh.depthWrite, true);
});

test('рёбра: в заливке нет, в «Гранях» сплошные, в рентгене + скрытые', () => {
  assert.equal(MODE_STYLE.shade.edges, 'none');
  assert.equal(MODE_STYLE.shade.selEdges, 'none');
  assert.equal(MODE_STYLE.edges.edges, 'visible');
  assert.equal(MODE_STYLE.xray.edges, 'xray');
  assert.equal(MODE_STYLE.wire.edges, 'none');
});

test('tech (Ч/Б): монохромная заливка, рёбра как в рентгене, выделение видимое', () => {
  const t = MODE_STYLE.tech;
  assert.ok(t, 'режим tech описан');
  assert.equal(t.mesh.transparent, false, 'заливка плотная');
  assert.equal(t.mesh.wireframe, false);
  assert.equal(t.edges, 'xray', 'рёбра со скрытыми — как в рентгене');
  assert.equal(t.selEdges, 'visible', 'у выделенного — сплошные рёбра');
  const p = edgePlan('tech', false, 0x112233);
  assert.equal(p.solid, true);
  assert.equal(p.hidden, true, 'двухпроходный рендер включён и в tech');
  assert.notEqual(p.color, 0x112233, 'рёбра принудительно чёрные, не цвет детали');
});

test('edgePlan: выделенный объект — свой цвет рёбер и свой цвет скрытых', () => {
  const p = edgePlan('xray', true, 0x112233);
  assert.equal(p.solid, true);
  assert.equal(p.hidden, true);
  assert.equal(p.color, SEL_EDGE_COLOR, 'цвет рёбер выделенного — не цвет детали');
  assert.equal(p.hiddenColor, MODE_STYLE.xray.selHiddenColor);
  const q = edgePlan('xray', false, 0x112233);
  assert.equal(q.color, 0x112233, 'обычный объект — цвет ребра детали');
  assert.equal(q.hiddenColor, 0x9aa3ad, 'скрытые рёбра — серые');
});

test('edgePlan: в режиме «Грани» скрытых рёбер нет', () => {
  const p = edgePlan('edges', false, null);
  assert.equal(p.solid, true);
  assert.equal(p.hidden, false);
  assert.equal(p.color, null, 'без цвета детали — обычный материал рёбер');
});

test('styleOf/modeTitle: неизвестный режим ⇒ заливка', () => {
  assert.equal(styleOf('нет-такого').title, 'Заливка');
  assert.equal(modeTitle('xray'), 'Рентген');
});
