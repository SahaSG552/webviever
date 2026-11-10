/**
 * Плоская геометрия SMLib — точные смещения и скругления.
 *
 * `_planar.js` пакета `@classcad/smlibwasm` — чистый TypeScript без wasm:
 * «Everything here is plain TypeScript and exact up to floating point: lines
 * stay lines and arcs stay circles». Поэтому 2D-операции выполняются
 * СИНХРОННО в главном потоке: wasm-ядро в проекте живёт только в worker'е
 * (BREP 3D-модели) и 2D-редактору не нужен.
 *
 * Импорт по относительному пути: наружу пакет отдаёт только корневой экспорт
 * (`exports: { "." }`), а `_planar` — внутренний модуль пакета.
 */
export * from '../../node_modules/@classcad/smlibwasm/dist/_planar.js';
