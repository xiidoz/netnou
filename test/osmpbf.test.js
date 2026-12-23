// Reading extracts of OpenStreetMap: what is taken of one is tested where it
// is used (shapes.test.js, towns.test.js, footpaths.test.js); here the marks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Marks } from '../server/lib/osmpbf.js';

test('marks: which numbers have one, how many there are, and how many before a number', () => {
  const marked = [0, 1, 31, 32, 33, 255, 256, 257, 511, 700, 999];
  const marks = new Marks(1000);
  for (const i of marked) marks.set(i);
  assert.equal(marks.count(), marked.length);
  for (let i = 0; i < 1000; i++) {
    assert.equal(marks.has(i), marked.includes(i), `mark ${i}`);
    assert.equal(marks.rank(i), marked.filter((m) => m < i).length, `before ${i}`);
  }
});
