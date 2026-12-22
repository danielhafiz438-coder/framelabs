import test from 'node:test';
import assert from 'node:assert/strict';
import { cropArea, moveCrop, resizeCrop, cropSettings } from '../crop.js';

test('the saved crop matches the selection geometry at a non-native ratio', () => {
  const area = cropArea(900, 600, 1, { cropX: 25, cropY: 75, cropZoom: 200 });
  assert.deepEqual(area, { x: 150, y: 225, width: 300, height: 300 });
  assert.deepEqual(cropSettings(area, 900, 600, 600), { cropX: 25, cropY: 75, cropZoom: 200 });
});

test('the default crop centres a portrait selection inside a landscape photo', () => {
  const area = cropArea(900, 600, 0.8);
  assert.deepEqual(area, { x: 210, y: 0, width: 480, height: 600 });
  assert.deepEqual(cropSettings(area, 900, 600, 480), { cropX: 50, cropY: 50, cropZoom: 100 });
});

test('moving the crop is bounded on both axes without resizing', () => {
  const start = { x: 50, y: 50, width: 400, height: 200 };
  assert.deepEqual(moveCrop(start, -500, 500, 600, 400), { x: 0, y: 200, width: 400, height: 200 });
});

test('dragging a crop corner preserves ratio and opposite corner', () => {
  const start = { x: 100, y: 100, width: 300, height: 200 };
  assert.deepEqual(resizeCrop(start, 150, 100, 'nw', 600, 400, 600), {x: 200,y: 500 / 3,width: 200,height: 400 / 3});
  assert.deepEqual(resizeCrop(start, -60, -40, 'se', 600, 400, 600), { x: 100, y: 100, width: 240, height: 160 });
});

test('resizing stops at the photo edge and the existing maximum zoom', () => {
  const start = { x: 100, y: 100, width: 300, height: 200 };
  assert.deepEqual(resizeCrop(start, 900, 900, 'se', 600, 400, 600), { x: 100, y: 100, width: 450, height: 300 });
  const smallest = resizeCrop(start, -900, -900, 'se', 600, 400, 600);
  assert.equal(smallest.width, 200);
  assert.equal(cropSettings(smallest, 600, 400, 600).cropZoom, 300);
});
