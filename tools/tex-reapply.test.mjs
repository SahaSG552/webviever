// tools/tex-reapply.test.mjs — повторное применение текстур после правок:
// материал без текстуры возвращает базовый материал (старый map снимается),
// в том числе у выделенного меша (обновляется origMat, выделение не сбивается).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { applyMaterialTextures } from '../src/build.js';

const MAP = {
  root: '',
  entries: {
    'без текстуры': { tex: null, hasTexture: false, color: '#445566' },
  },
};

test('applyMaterialTextures: смена материала на без-текстурный снимает старый map', async () => {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => MAP });
  try {
    const node = { uid: 1, panel: { mat: 'без текстуры', matColor: '556677', tex: 0 } };
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    mesh.userData.node = node;
    const oldMap = new THREE.Texture();
    mesh.material.map = oldMap;
    mesh.userData.texMat = true;
    mesh.userData.baseMat = mesh.material;

    const n = await applyMaterialTextures(mesh);
    assert.equal(n, 0, 'текстуры у материала нет');
    assert.equal(mesh.userData.texMat, false);
    assert.equal(mesh.material.map, null, 'старый map снят');
    assert.notEqual(mesh.material, oldMap);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('applyMaterialTextures: у выделенного меша обновляется origMat, выделение не трогаем', async () => {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => MAP });
  try {
    const node = { uid: 2, panel: { mat: 'без текстуры', matColor: '556677', tex: 0 } };
    const selMat = new THREE.MeshStandardMaterial({ color: 0x00aaff });
    const origMat = new THREE.MeshStandardMaterial({ color: 0x112233 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), selMat);
    mesh.userData.node = node;
    mesh.userData.origMat = origMat;
    mesh.userData.texMat = true;
    mesh.userData.baseMat = origMat;

    await applyMaterialTextures(mesh);
    assert.equal(mesh.material, selMat, 'выделение остаётся выделением');
    assert.notEqual(mesh.userData.origMat, origMat, 'origMat заменён базовым материалом');
    assert.equal(mesh.userData.texMat, false);
    assert.equal(mesh.userData.origMat.map || null, null);
  } finally {
    globalThis.fetch = prevFetch;
  }
});
