import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { sketchToJson, sketchFromJson, sketchToXml, sketchFromXml } from '../src/sketch/persist.js';

test('json round trip keeps every field', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  const l = M.addLine(sk, a, b, { loop: 0, role: 'cut' });
  sk.constraints.push({ id: 1, type: 'length', refs: [M.E(l)], value: 100 });
  sk.dims.push({ id: 1, constraint: 1, x: 50, y: 5 });
  const back = sketchFromJson(sketchToJson(sk));
  assert.deepEqual(back.points, sk.points);
  assert.deepEqual(back.entities, sk.entities);
  assert.deepEqual(back.constraints, sk.constraints);
  assert.deepEqual(back.dims, sk.dims);
});

test('junk and wrong version are rejected', () => {
  assert.equal(sketchFromJson(''), null);
  assert.equal(sketchFromJson('{'), null);
  assert.equal(sketchFromJson('{"v":2,"points":[]}'), null);
  assert.equal(sketchFromJson('{"v":1,"points":"x"}'), null);
});

test('xml is ascii only and parses back', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 10, 0);
  M.addLine(sk, a, b, { loop: 0, name: 'Паз' });
  const xml = sketchToXml(sk, ' ');
  assert.ok(/^[\x00-\x7f]*$/.test(xml));
  assert.ok(xml.startsWith(' <sketch v="1">'));
  const back = sketchFromXml({ textContent: xml.replace(/^\s*<sketch v="1">/, '').replace(/<\/sketch>\s*$/, '') });
  assert.equal(back.entities.length, 1);
  assert.equal(back.entities[0].meta.name, 'Паз');
});
