// tools/furn.mesh.test.mjs — F6: меши фурнитуры и связь с каталогом.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseMeshBlob, isCutoutGroup, parseFurnitureMesh } from '../src/furn/mesh.js';
import { furnitureFileForName, meshForFile, meshForFurnitureName } from '../src/furn/meshes.js';
import { buildFurnitureMesh, buildFastenerFrame, frameSelectionMaterial } from '../src/furn/view.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const meshes = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'furniture-meshes.json'), 'utf8'));
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'furniture.json'), 'utf8'));

test('F6: группы отверстий не считаются объёмной фурнитурой', () => {
  assert.equal(isCutoutGroup('Вырез'), true);
  assert.equal(isCutoutGroup('Отверстие'), true);
  assert.equal(isCutoutGroup('Хром'), false);
  assert.equal(isCutoutGroup('Пластик для фурнитуры'), false);
});

test('F6: публикация содержит треугольники и не содержит вырезов', () => {
  assert.ok(meshes.files && Object.keys(meshes.files).length >= 1);
  for (const entry of Object.values(meshes.files)) {
    assert.ok(entry.triangles > 0);
    for (const g of entry.groups) {
      assert.equal(isCutoutGroup(g.name), false, 'группа-вырез не публикуется');
      assert.equal(g.positions.length, g.triangles * 9);
      assert.equal(g.normals.length, g.positions.length);
      assert.ok(g.positions.every(Number.isFinite));
    }
  }
});

test('F6: меш находится по имени позиции каталога', () => {
  const name = 'Крепление задней стенки, 15х15 мм с саморезом (Артикул KZS15X15) шаг 300';
  const file = furnitureFileForName(catalog, name);
  assert.ok(file && /Крепление задней стенки/.test(file));
  const entry = meshForFurnitureName(catalog, meshes, name);
  assert.ok(entry, 'меш найден по имени');
  assert.ok(entry.triangles > 0);
  assert.equal(meshForFile(meshes, file.replace(/\//g, String.fromCharCode(92))), entry, 'путь с обратными слешами');
});

test('F6: three-группа собирается без WebGL', () => {
  const entry = Object.values(meshes.files)[0];
  const g = buildFurnitureMesh(entry, { uid: 1 });
  assert.ok(g && g.children.length > 0);
  assert.ok(g.children.every(c => c.geometry.getAttribute('position').count % 3 === 0));
  assert.equal(g.children[0].userData.furnitureMesh, true);
});

test('F6: разбор реального .fr3d даёт только объёмные группы', async () => {
  const file = 'E:/Работа/YandexDisk/Bazis8/Кабанизм/#_Фрагменты/ЛАЙТ/Фурнитура/Навески Camar/Навеска CAMAR 807 лев врезная.fr3d';
  if (!fs.existsSync(file)) return;
  const mesh = await parseFurnitureMesh(fs.readFileSync(file));
  assert.ok(mesh && mesh.triangles > 0);
  assert.ok(mesh.groups.every(g => !g.cutout));
  assert.ok(mesh.cutoutGroups.some(g => /Вырез/i.test(g.name)), 'вырез распознан и отброшен');
});

test('F6: без меша фурнитура видна гранями по fast.drill', () => {
  const node = {
    uid: 2, type: 'fastener', name: 'Эксцентрик 16/34',
    fast: { drill: [
      { x: 0, y: 0, z: 0, r: 7.5, depth: 13, axis: 2, sign: 1 },
      { x: 0, y: 0, z: 0, r: 2.5, depth: 13, axis: 0, sign: -1 },
    ] },
  };
  const g = buildFastenerFrame(node);
  assert.ok(g && g.children.length === 2);
  assert.equal(g.userData.furnitureFrame, true);
  assert.ok(g.children.every(c => c.children[0].userData.furnitureFrame && c.children[0].userData.node === node));
  assert.ok(g.children.every(c => c.children.some(x => x.isMesh && !x.material.wireframe)), 'грани, а не проволочная сетка');
  assert.ok(g.children.every(c => c.children.some(x => x.isLineSegments)), 'рёбра поверх граней');
  assert.ok(g.children.every(c => c.children.every(x => !(x.isMesh && x.geometry.type === 'BoxGeometry'))),
    'у фурнитуры с формой сверления нет маркера-кубика — только грани');
  assert.ok(g.children.every(c => c.children[0].geometry.getAttribute('position').count > 0));
  // фурнитура без формы сверления тоже должна быть видна/выбираема
  const marker = buildFastenerFrame({ uid: 3, type: 'fastener', name: 'Крышечка', fast: { drill: [] } });
  assert.ok(marker && marker.children.length === 1);
  assert.equal(frameSelectionMaterial().wireframe, false, 'выделение — заливка граней');
});
