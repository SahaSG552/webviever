// tools/furn-mesh-export.mjs — публикация мешей фурнитуры (.f3d/.fr3d).
//
// Читает пути Furniture/File из public/furniture.json, находит файлы в
// библиотеках Базиса, разбирает ExtraInfo (src/furn/mesh.js) и пишет
// public/furniture-meshes.json. В публикацию попадает ТОЛЬКО объёмная
// геометрия; группы «Вырез»/«Отверстие» помечаются cutout и не рисуются.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFurnitureMesh } from '../src/furn/mesh.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG = path.join(ROOT, 'public', 'furniture.json');
const OUT = path.join(ROOT, 'public', 'furniture-meshes.json');
const LIB_ROOTS = [
  'E:/Работа/YandexDisk/Bazis8/Кабанизм/#_Фрагменты',
  'E:/Работа/YandexDisk/Bazis8/Кабанизм/#_Крепеж и фурнитура',
];
const EXT = new Set(['.f3d', '.fr3d']);

function normRel(p) {
  return String(p || '').split(String.fromCharCode(92)).join('/').replace(/^\/+/, '').toLowerCase();
}

function allFiles() {
  const map = new Map();
  for (const root of LIB_ROOTS) {
    if (!fs.existsSync(root)) continue;
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) { walk(abs); continue; }
        if (!EXT.has(path.extname(e.name).toLowerCase())) continue;
        const rel = path.relative(root, abs).split(String.fromCharCode(92)).join('/');
        if (!map.has(normRel(rel))) map.set(normRel(rel), abs);
      }
    };
    walk(root);
  }
  return map;
}

function fileRefs(cat) {
  const refs = new Map();
  const add = (file) => { if (file) refs.set(normRel(file), String(file).split(String.fromCharCode(92)).join('/')); };
  for (const g of cat.groups || []) for (const f of g.fasteners || []) {
    add(f.file);
    for (const fu of f.furniture || []) add(fu.file);
  }
  for (const s of cat.schemes || []) {
    add(s.file);
    for (const p of s.positions || []) add(p.file);
    for (const fu of s.furniture || []) add(fu.file);
  }
  return refs;
}

const cat = JSON.parse(fs.readFileSync(CATALOG, 'utf8'));
const available = allFiles();
const refs = fileRefs(cat);
const files = {};
let triangles = 0, cutout = 0, missing = 0;
for (const [key, rel] of refs) {
  const abs = available.get(key);
  if (!abs) { missing++; continue; }
  try {
    const mesh = await parseFurnitureMesh(fs.readFileSync(abs));
    if (!mesh) continue;
    files[rel] = {
      source: abs,
      triangles: mesh.triangles,
      groups: mesh.groups.map(g => ({
        name: g.name,
        triangles: g.triangles,
        positions: Array.from(g.positions),
        normals: Array.from(g.normals),
      })),
    };
    triangles += mesh.triangles;
    cutout += mesh.cutoutGroups.reduce((s, g) => s + g.triangles, 0);
  } catch (e) {
    console.warn('! ' + rel + ': ' + e.message);
  }
}
const out = {
  generated: new Date().toISOString(),
  format: 1,
  source: 'Furniture/File (public/furniture.json)',
  roots: LIB_ROOTS,
  files,
  stats: { files: Object.keys(files).length, triangles, cutoutTriangles: cutout, missing },
};
fs.writeFileSync(OUT, JSON.stringify(out) + '\n', 'utf8');
const check = process.argv.includes('--check');
console.log(`мешей: ${out.stats.files}, треугольников: ${triangles}, вырезов (не рисуем): ${cutout}, не найдено файлов: ${missing}`);
console.log('→ ' + path.relative(ROOT, OUT) + (check ? ' (--check)' : ''));
if (check && !out.stats.files) process.exit(1);
