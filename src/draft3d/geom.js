// src/draft3d/geom.js — реэкспорт мирового ядра (бывшее содержимое модуля).
//
// Ядро переехало в src/geom/world.js (слой L1: чистая геометрия, без DOM и
// three.js). Здесь остался тонкий реэкспорт — чтобы старые импорты
// (src/draft3d/tool.js, src/draft3d/index.js, тесты) продолжали работать.

export * from '../geom/world.js';
