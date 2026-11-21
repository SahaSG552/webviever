// src/furn/meshes.js — публикация мешей фурнитуры и связь с каталогом.

let cache = null;

/** Загрузить public/furniture-meshes.json (один раз). */
export async function loadFurnitureMeshes(url = '/furniture-meshes.json') {
  if (cache) return cache;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    cache = await r.json();
  } catch {
    cache = { files: {}, stats: { files: 0, triangles: 0 } };
  }
  return cache;
}

export function resetFurnitureMeshes() { cache = null; }

const normPath = (s) => String(s || '').split(String.fromCharCode(92)).join('/').toLowerCase();
const baseName = (s) => String(s || '').split('\r')[0].trim().toLowerCase();

/** Имя из каталога → путь Furniture/File (если есть). */
export function furnitureFileForName(cat, name) {
  const want = baseName(name);
  if (!cat || !want) return null;
  const fromFastener = (f) => {
    if (!f) return null;
    if (baseName(f.name) !== want) return null;
    const direct = f.file || null;
    const via = (f.furniture || []).find(x => x && x.file);
    return direct || (via && via.file) || null;
  };
  for (const g of cat.groups || []) {
    for (const f of g.fasteners || []) {
      const file = fromFastener(f);
      if (file) return file;
    }
  }
  for (const s of cat.schemes || []) {
    for (const p of s.positions || []) {
      const file = fromFastener(p);
      if (file) return file;
    }
  }
  return null;
}

/** Запись меша по относительному пути (регистронезависимо). */
export function meshForFile(meshes, file) {
  if (!meshes || !file) return null;
  const direct = meshes.files[file] || meshes.files[String(file).split(String.fromCharCode(92)).join('/')];
  if (direct) return direct;
  const key = normPath(file);
  for (const [k, v] of Object.entries(meshes.files || {})) {
    if (normPath(k) === key) return v;
  }
  return null;
}

/** Меш для узла фурнитуры (по имени позиции). */
export function meshForFurnitureName(cat, meshes, name) {
  return meshForFile(meshes, furnitureFileForName(cat, name));
}
