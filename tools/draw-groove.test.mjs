import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readB3d } from '../src/b3d/readb3d.js';
import { grooveGeom, grooveOutline, trajStations } from '../src/draw/groove.js';
import { loftStations } from '../src/opgeom.js';

const bytes = new Uint8Array(readFileSync(new URL('../public/samples/AR276-3.b3d', import.meta.url)));
const { model } = await readB3d(bytes);
const panels = [];
const visit = node => {
  if (node?.artPos === '42' && node.panel?.cuts?.length) panels.push(node.panel);
  for (const child of node?.children || []) visit(child);
};
visit(model.root);
assert.ok(panels.length > 0, 'sample contains a panel at position 42 with grooves');

for (const panel of panels) {
  const index = panel.cuts.findIndex(cut => cut.name === 'Паз_провода');
  assert.notEqual(index, -1, 'position 42 contains the wire groove');
  const cut = panel.cuts[index];
  const outline = grooveOutline(grooveGeom(cut, panel.thickness))[0];
  const rounded = outline.map(p => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100]);
  assert.deepEqual(rounded, [
    [3, 176], [75, 176], [75, 3], [91, 3], [91, 192], [3, 192]
  ], 'PDF groove contour uses the miter intersection at its right-angle turn');

  const stations = loftStations(cut.traj.elems);
  const drawStations = trajStations(cut.traj.elems);
  const findCorner = list => list.find(s => Math.abs(s.p.x - 83) < 1e-5 && Math.abs(s.p.y - 184) < 1e-5);
  const corner = findCorner(stations), drawCorner = findCorner(drawStations);
  assert.ok(corner && drawCorner, 'the selection, BREP and drawing sweeps include the shared corner station');
  assert.deepEqual(drawCorner.d, { x: 0, y: -1 }, 'the drawing station retains the outgoing segment direction for mitering');
}

console.log(`✓ position 42 groove geometry: ${panels.length} panel(s)`);
