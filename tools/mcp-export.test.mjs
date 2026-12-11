// tools/mcp-export.test.mjs - export_b64 must survive large meshes.
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createMcpApi } from '../src/app/mcp-api.js';

test('exportB64: 200 KB of binary data does not blow the call stack', async () => {
  const bytes = new Uint8Array(200000);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 256;
  const api = createMcpApi({
    collectBrepItems: () => [{ uid: '1' }],
    exportMeshWorld: async () => ({ data: bytes }),
  });
  const b64 = await api.exportB64('stl');
  assert.equal(b64.length, Math.ceil(bytes.length / 3) * 4);
  assert.equal(Buffer.from(b64, 'base64').length, bytes.length);
});

test('exportB64: no BREP panels is an honest error', async () => {
  const api = createMcpApi({ collectBrepItems: () => [] });
  await assert.rejects(() => api.exportB64('stl'), /BREP/);
});
