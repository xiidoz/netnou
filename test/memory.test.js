import assert from 'node:assert/strict';
import { test } from 'node:test';
import { giveBack } from '../server/lib/memory.js';

test('lists that are given back are empty, with every view of the same memory, and may be given back again', () => {
  const [list, other] = [new Float64Array(1000), new Int32Array(10)];
  const part = list.subarray(10, 20);
  giveBack(list, null, part, undefined);
  giveBack(list);
  assert.deepEqual([list.length, part.length, other.length], [0, 0, 10]);
});
