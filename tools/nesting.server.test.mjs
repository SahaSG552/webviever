// tools/nesting.server.test.mjs — server nesting client
// (src/nesting/server.js): fake fetch, no live wm-nesting needed.
// ASCII-only on purpose.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildServerPayload, materialsFromGroups, solveOnServer,
  serverResultToSheets, loadServerSettings, saveServerSettings,
  DEFAULT_SERVER_URL, DEFAULT_TIME_LIMIT_S, SERVER_URL_KEY,
} from '../src/nesting/server.js';
import { groupParts, instancePartMap } from '../src/nesting/group.js';
import { resolveMaterialParams } from '../src/nesting/material-params.js';
import { sheetToDxf } from '../src/nesting/export.js';

function rectPart(pos = 1) {
  const w = 600;
  const h = 400;
  return {
    part_id: `P${pos}`, pos, name: 'Rect', qty: 2, thickness: 16,
    material: 'Oak', matArt: 'ART1', tex: 0, rotation_allow: -1,
    size: { w, h }, blank: { blankW: w, blankH: h },
    contours: [{ outer: [[0, 0], [w, 0], [w, h], [0, h]], holes: [] }],
    contour: {
      elems: [
        { t: 'line', p1: { x: 0, y: 0 }, p2: { x: w, y: 0 } },
        { t: 'line', p1: { x: w, y: 0 }, p2: { x: w, y: h } },
        { t: 'line', p1: { x: w, y: h }, p2: { x: 0, y: h } },
        { t: 'line', p1: { x: 0, y: h }, p2: { x: 0, y: 0 } },
      ],
    },
    holes: [{ x: 100, y: 50, r: 5, axis: 'face' }],
    area: w * h,
  };
}

function groupsOf(part) {
  const params = resolveMaterialParams(part, null, {
    sheets: [{ w: 2000, h: 1000 }], trimMm: 10, kerf: 4, rotation: 'free',
  });
  return groupParts([part], new Map([[params.key, params]]));
}

function nestingDocFixture() {
  return {
    version: 1, units: 'mm', article: {}, params: { kerf: 0, spacing: 0, sheet_margin: 0 },
    parts: [rectPart()], skipped: { profiles: 0, hardware: 0 },
  };
}

test('payload: materials[] from group params + params.time_limit_s', () => {
  const groups = groupsOf(rectPart());
  const mats = materialsFromGroups(groups);
  assert.equal(mats.length, 1);
  assert.equal(mats[0].matArt, 'ART1');
  assert.equal(mats[0].thickness, 16);
  assert.deepEqual(mats[0].sheets, [{ w: 2000, h: 1000 }]);
  assert.equal(mats[0].trim_mm, 10);
  assert.equal(mats[0].kerf, 4);
  assert.equal(mats[0].rotation, 'free');
  assert.equal(mats[0].key, groups[0].key);

  const payload = buildServerPayload(nestingDocFixture(), groups);
  assert.deepEqual(payload.materials, mats);
  assert.equal(payload.params.time_limit_s, DEFAULT_TIME_LIMIT_S);
  assert.equal(payload.parts.length, 1);

  const custom = buildServerPayload(nestingDocFixture(), groups, { timeLimitS: 7 });
  assert.equal(custom.params.time_limit_s, 7);
});

test('solveOnServer: fake 200 returns groups as-is, posts JSON to endpoint', async () => {
  const groups = groupsOf(rectPart());
  const payload = buildServerPayload(nestingDocFixture(), groups, { timeLimitS: 5 });
  const serverBody = {
    groups: [{
      key: groups[0].key, material: 'Oak', matArt: 'ART1', thickness: 16,
      trim_mm: 10, sheets_used: 1, utilization: 0.4,
      placements: [{
        part_id: 'P1', pos: 1, desig: '', name: 'Rect', material: 'Oak', matArt: 'ART1',
        instance: 0, sheet_n: 0, x: 10, y: 20, rotation: 30, mirror: 0,
        sheet: { w: 2000, h: 1000 },
      }],
      stats: { parts_placed: 1, parts_total: 2 },
    }],
    unplaced: [{ part_id: 'P1', pos: 1, instance: 1, reason: 'not placed by solver' }],
    sheets_used: 1, parts_placed: 1, parts_total: 2, utilization: 0.4,
  };
  let seenUrl = null;
  let seenBody = null;
  let seenMethod = null;
  const fetchImpl = async (url, init) => {
    seenUrl = url;
    seenMethod = init.method;
    seenBody = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => serverBody };
  };
  const data = await solveOnServer(payload, { url: 'http://127.0.0.1:8090/', fetchImpl });
  assert.equal(seenUrl, 'http://127.0.0.1:8090/nesting/api/parts/json');
  assert.equal(seenMethod, 'POST');
  assert.ok(Array.isArray(seenBody.materials) && seenBody.materials.length === 1);
  assert.equal(seenBody.params.time_limit_s, 5);
  assert.deepEqual(data, serverBody);
});

test('solveOnServer: HTTP 500 is an honest error with status and body', async () => {
  const fetchImpl = async () => ({ ok: false, status: 500, text: async () => 'boom: solver died' });
  await assert.rejects(
    solveOnServer({}, { url: DEFAULT_SERVER_URL, fetchImpl }),
    (err) => {
      assert.equal(err.code, 'http');
      assert.equal(err.status, 500);
      assert.match(err.message, /500/);
      assert.match(err.message, /boom/);
      return true;
    },
  );
});

test('solveOnServer: network failure hints at the service URL', async () => {
  const fetchImpl = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(
    solveOnServer({}, { url: DEFAULT_SERVER_URL, fetchImpl }),
    (err) => {
      assert.equal(err.code, 'network');
      assert.match(err.message, /127\.0\.0\.1:8090/);
      assert.match(err.message, /wm-nesting/);
      return true;
    },
  );
});

test('solveOnServer: never-resolving fetch times out via abort/race', async () => {
  const fetchImpl = () => new Promise(() => {}); // ignores signal, never settles
  await assert.rejects(
    solveOnServer({}, { url: DEFAULT_SERVER_URL, fetchImpl, timeoutMs: 30 }),
    (err) => {
      assert.equal(err.code, 'timeout');
      return true;
    },
  );
});

test('solveOnServer: broken JSON and missing groups are distinct errors', async () => {
  const badJson = async () => ({
    ok: true, status: 200,
    json: async () => { throw new SyntaxError('Unexpected token'); },
  });
  await assert.rejects(solveOnServer({}, { fetchImpl: badJson }),
    (err) => err.code === 'bad_json');

  const noGroups = async () => ({ ok: true, status: 200, json: async () => ({ hello: 1 }) });
  await assert.rejects(solveOnServer({}, { fetchImpl: noGroups }),
    (err) => err.code === 'bad_response' && /groups/.test(err.message));
});

test('settings: defaults, save/load roundtrip in injected storage', () => {
  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, v),
  };
  assert.deepEqual(loadServerSettings(storage), {
    url: DEFAULT_SERVER_URL, timeLimitS: DEFAULT_TIME_LIMIT_S,
  });
  saveServerSettings(storage, { url: 'http://localhost:9999', timeLimitS: 12 });
  assert.equal(mem.get(SERVER_URL_KEY), 'http://localhost:9999');
  assert.deepEqual(loadServerSettings(storage), { url: 'http://localhost:9999', timeLimitS: 12 });
  assert.deepEqual(loadServerSettings(null), {
    url: DEFAULT_SERVER_URL, timeLimitS: DEFAULT_TIME_LIMIT_S,
  });
});

test('serverResultToSheets: groups by (group, sheet_n, sheet), origin anchor, part resolved', () => {
  const part = rectPart();
  const groups = groupsOf(part);
  const data = {
    groups: [{
      key: 'server-side-key', material: 'Oak', matArt: 'ART1', thickness: 16, trim_mm: 10,
      placements: [
        {
          part_id: 'P1', pos: 1, instance: 0, sheet_n: 0, x: 10, y: 10,
          rotation: 30, mirror: 0, sheet: { w: 2000, h: 1000 },
        },
        {
          part_id: 'P1', pos: 1, instance: 1, sheet_n: 1, x: 40, y: 60,
          rotation: 0, mirror: 1, sheet: { w: 2000, h: 1000 },
        },
      ],
      stats: {},
    }],
    unplaced: [{ part_id: 'P9', reason: 'no contour' }],
    sheets_used: 2, parts_placed: 2, parts_total: 3, utilization: 0.3,
  };
  const result = serverResultToSheets(data, groups);
  assert.equal(result.source, 'server');
  assert.equal(result.sheets.length, 2);
  assert.deepEqual(result.sheets[0].format, { w: 2000, h: 1000 });
  assert.deepEqual(result.sheets[0].offset, { x: 0, y: 0 });
  const pl0 = result.sheets[0].placements[0];
  assert.equal(pl0.part, part);
  assert.equal(pl0.anchor, 'origin');
  assert.equal(pl0.rotation, 30);
  assert.equal(pl0.mirror, false);
  // rotated bbox of 600x400 at 30deg: w=600*cos30+400*sin30, h=600*sin30+400*cos30
  assert.equal(pl0.w, 719.62); // r2-rounded bbox dims
  assert.equal(pl0.h, 646.41);
  const pl1 = result.sheets[1].placements[0];
  assert.equal(pl1.mirror, true);
  assert.equal(pl1.rot, 0);
  assert.deepEqual(result.unplaced, [{ part_id: 'P9', reason: 'no contour' }]);
  assert.equal(result.server.parts_total, 3);

  // DXF export works for server placements (origin anchor + mirror branch)
  const dxf = sheetToDxf(result.sheets[1], instancePartMap(groups));
  assert.match(dxf, /SECTION/);
  assert.match(dxf, /CUT/);
});
