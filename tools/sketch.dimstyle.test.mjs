/**
 * Тесты стиля размеров (Ф5г): dimStyleOf/setDimStyle/formatDimValue
 * и round-trip dimStyle через persist (sketchToJson → sketchFromJson).
 */
import { createSketch } from '../src/sketch/model.js';
import {
  DEFAULT_DIM_STYLE, dimStyleOf, setDimStyle, formatDimValue
} from '../src/sketch/dims.js';
import { sketchToJson, sketchFromJson } from '../src/sketch/persist.js';

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('FAIL  ' + name + ' :: ' + e.message); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'условие не выполнено'); }
function eq(a, b, msg) {
  const sa = typeof a === 'object' && a !== null ? JSON.stringify(a) : String(a);
  const sb = typeof b === 'object' && b !== null ? JSON.stringify(b) : String(b);
  if (sa !== sb) throw new Error((msg || 'не равно') + `: ${sa} != ${sb}`);
}

/* ---------------- formatDimValue ---------------- */

test('formatDimValue: точность resolution', () => {
  const st = { ...DEFAULT_DIM_STYLE, resolution: 2 };
  eq(formatDimValue(12.5, st), '12.50');
  eq(formatDimValue(12.5, { ...st, resolution: 0 }), '13');
  eq(formatDimValue(12.504, { ...st, resolution: 3 }), '12.504');
});

test('formatDimValue: zeroSuppress убирает хвостовые нули', () => {
  const st = { ...DEFAULT_DIM_STYLE, resolution: 2, zeroSuppress: true };
  eq(formatDimValue(12.5, st), '12.5');
  eq(formatDimValue(12, st), '12');
  eq(formatDimValue(0, { ...st, resolution: 2 }), '0');
  eq(formatDimValue(-0.001, st), '0');
  // resolution 0 — нули и так нет
  eq(formatDimValue(12, { ...st, resolution: 0 }), '12');
});

test('formatDimValue: символы вида Ø / R / °', () => {
  const st = { ...DEFAULT_DIM_STYLE, resolution: 1 };
  eq(formatDimValue(16, st, 'diameter'), 'Ø16.0');
  eq(formatDimValue(8, st, 'radius'), 'R8.0');
  eq(formatDimValue(90, st, 'angle'), '90.0°');
  eq(formatDimValue(100, st, 'linear'), '100.0');
  eq(formatDimValue(100, st, 'aligned'), '100.0', 'aligned читается как линейный');
});

test('formatDimValue: префикс и суффикс вокруг всего текста', () => {
  const st = { ...DEFAULT_DIM_STYLE, resolution: 0, prefix: 'кр-', suffix: ' мм' };
  eq(formatDimValue(20, st), 'кр-20 мм');
  eq(formatDimValue(20, st, 'diameter'), 'кр-Ø20 мм');
});

test('formatDimValue: без стиля — умолчания, кривой стиль не роняет', () => {
  eq(formatDimValue(12.5), '12.50');
  eq(formatDimValue(12.5, null), '12.50');
  eq(formatDimValue(12.5, { resolution: 'x' }), '12.50');
});

/* ---------------- dimStyleOf / setDimStyle ---------------- */

test('dimStyleOf: пустой скетч — умолчания', () => {
  const sk = createSketch();
  eq(dimStyleOf(sk), DEFAULT_DIM_STYLE);
});

test('dimStyleOf: мусор отбрасывается, границы полей', () => {
  const sk = createSketch();
  sk.dimStyle = {
    textHeight: 1000,      // вне 6..40
    arrow: 'triangle',     // не в домене
    extOffset: -5,         // отрицательный
    resolution: 9,         // вне 0..4
    zeroSuppress: 1, prefix: 42
  };
  const st = dimStyleOf(sk);
  eq(st.textHeight, DEFAULT_DIM_STYLE.textHeight);
  eq(st.arrow, DEFAULT_DIM_STYLE.arrow);
  eq(st.extOffset, DEFAULT_DIM_STYLE.extOffset);
  eq(st.resolution, DEFAULT_DIM_STYLE.resolution);
  eq(st.zeroSuppress, true, 'любоеtruthy → true');
  eq(st.prefix, '', 'не-строка → пусто');
  // границы валидных значений сохраняются
  sk.dimStyle = { textHeight: 6, resolution: 4, extExtend: 3 };
  const st2 = dimStyleOf(sk);
  eq(st2.textHeight, 6);
  eq(st2.resolution, 4);
  eq(st2.extExtend, 3);
});

test('setDimStyle: патч поверх текущего, возврат нормализованный', () => {
  const sk = createSketch();
  const s1 = setDimStyle(sk, { arrow: 'dot', resolution: 1 });
  eq(s1.arrow, 'dot');
  eq(s1.resolution, 1);
  eq(s1.textHeight, DEFAULT_DIM_STYLE.textHeight, 'остальное — из умолчаний');
  const s2 = setDimStyle(sk, { prefix: 'A' });
  eq(s2.arrow, 'dot', 'предыдущий патч сохранился');
  eq(s2.prefix, 'A');
  eq(sk.dimStyle.resolution, 1, 'записано в sk.dimStyle');
});

/* ---------------- persist round-trip ---------------- */

test('persist: dimStyle переживает sketchToJson → sketchFromJson', () => {
  const sk = createSketch();
  setDimStyle(sk, { arrow: 'arrow', textHeight: 14, resolution: 3, zeroSuppress: true, suffix: ' мм' });
  const json = sketchToJson(sk);
  const back = sketchFromJson(JSON.parse(JSON.stringify(json)));
  const st = dimStyleOf(back);
  eq(st.arrow, 'arrow');
  eq(st.textHeight, 14);
  eq(st.resolution, 3);
  eq(st.zeroSuppress, true);
  eq(st.suffix, ' мм');
  // без стиля — тоже читается (умолчания)
  const plain = sketchFromJson(sketchToJson(createSketch()));
  eq(dimStyleOf(plain), DEFAULT_DIM_STYLE);
});

console.log(`\n${passed} ok / ${failed} FAIL`);
if (failed) process.exit(1);
