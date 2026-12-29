// The code in the short address of a connection (#477, server/lib/connection-code.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codeOf, lineCode, readCode, shortOf, writeCode } from '../server/lib/connection-code.js';

const [plaerrer, hbf, erlangen] = ['stop/nuernberg-plaerrer', 'stop/nuernberg-hbf', 'stop/erlangen'].map(codeOf);
const ride = (time, line, on, off) => ({ time, line: lineCode(line), on: on === null ? null : shortOf(on), off: off === null ? null : shortOf(off) });
const DIRECT = { from: plaerrer, to: erlangen, day: '2027-01-08', rides: [ride('1105', 's1', null, null)] };
const CHANGED = { ...DIRECT, rides: [ride('0000', 'u3', plaerrer, hbf), ride('2359', 's1', null, null)] };

test('a connection is written as a short code of letters and digits, and read again', () => {
  for (const named of [DIRECT, CHANGED, { ...DIRECT, day: '2020-01-01' }, { ...DIRECT, day: '2093-11-30', rides: Array(8).fill(ride('1337', '10', hbf, erlangen)) }]) {
    const code = writeCode(named);
    assert.match(code, /^[0-9bcdfghjkmnpqrstvwxyz]+$/);
    assert.deepEqual(readCode(code), named, code);
  }
  // (the ends in seven letters each, the day in three; a ride in five, with four for each stop that is not said by another)
  assert.deepEqual([writeCode(DIRECT).length, writeCode(CHANGED).length], [22, 35]);
});

test('the same address has the same code in every version: links sent before are read by it', () => {
  assert.equal(writeCode(CHANGED), '1mhddt9byd565w2vg00gk0ddt9nxs9zzbpx');
});

test('what is no code of a connection is none', () => {
  const code = writeCode(CHANGED);
  for (const wrong of ['', 'x', code.slice(0, -1), `${code}0`, code.slice(0, 17), code.toUpperCase(), code.replace(/.$/, 'a'), `${code}/2`, writeCode({ ...DIRECT, rides: Array(9).fill(ride('1200', '4', hbf, erlangen)) })]) assert.equal(readCode(wrong), null, wrong);
  // (where one gets off is said of every ride but the last)
  assert.equal(readCode(writeCode({ ...DIRECT, rides: [ride('1105', 's1', null, null), ride('1200', 's1', null, null)] })), null);
});

test('stops and lines have codes of their own, spread evenly', () => {
  const codes = Array.from({ length: 20_000 }, (_, i) => codeOf(`stop/halt-${i}`));
  assert.ok(codes.every((code) => Number.isInteger(code) && code >= 0 && code < 30 ** 7));
  assert.equal(new Set(codes).size, codes.length);
  // (of 20,000 with a code of 810,000 about 245 pairs share one)
  const shared = codes.length - new Set(codes.map(shortOf)).size;
  assert.ok(shared > 180 && shared < 310, String(shared));
  const lines = new Set(Array.from({ length: 400 }, (_, i) => lineCode(String(i))));
  assert.ok(lines.size > 370, String(lines.size));
});
