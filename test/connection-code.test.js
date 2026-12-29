// The code in the short address of a connection (#477, server/lib/connection-code.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codeOf, lineCode, readCode, shortOf, writeCode } from '../server/lib/connection-code.js';

const [plaerrer, hbf, erlangen] = ['stop/nuernberg-plaerrer', 'stop/nuernberg-hbf', 'stop/erlangen'].map(codeOf);
const ride = (day, minute, line, on, off) => ({ day, minute, line: lineCode(line), on: on === null ? null : shortOf(on), off: off === null ? null : shortOf(off) });
const DIRECT = { from: plaerrer, to: erlangen, rides: [ride('20270108', 665, 's1', null, null)] };
const CHANGED = { ...DIRECT, rides: [ride('20270108', 0, 'u3', plaerrer, hbf), ride('20270108', 1439, 's1', null, null)] };

test('a connection is written as a short code of letters and digits, and read again', () => {
  for (const named of [DIRECT, CHANGED, { ...DIRECT, rides: [ride('20200101', 0, 's1', null, null)] }, { ...DIRECT, rides: Array(8).fill(ride('20931130', 817, '10', hbf, erlangen)) }]) {
    const code = writeCode(named);
    assert.match(code, /^[0-9bcdfghjkmnpqrstvwxyz]+$/);
    assert.deepEqual(readCode(code), named, code);
  }
  // (the ends in seven letters each, the day in three; a ride in five, with four for each stop that is not said by another)
  assert.deepEqual([writeCode(DIRECT).length, writeCode(CHANGED).length], [22, 35]);
});

test('each ride has its own day: after a night, a weekend, the end of a year, or before the one it is caught from', () => {
  const days = (...rides) => readCode(writeCode({ ...DIRECT, rides: rides.map(([day, minute], k) => ride(day, minute, '7', hbf, k === rides.length - 1 ? null : hbf)) })).rides.map(({ day, minute }) => `${day} ${minute}`);
  // (from a Saturday to the Monday; three days on, the furthest a search looks; the 25th hour of the day the clocks go back)
  for (const rides of [[['20270109', 790], ['20270111', 450]], [['20261231', 1435], ['20270101', 5], ['20270101', 30]], [['20270109', 300], ['20270112', 30]], [['20261024', 1430], ['20261025', 1499], ['20261026', 0]],
    // (planned before the ride to it, which is just before midnight or after it: caught as it is late)
    [['20270109', 5], ['20270108', 1435]], [['20270108', 1430], ['20270108', 1425]]]) assert.deepEqual(days(...rides), rides.map((one) => one.join(' ')));
});

test('the same address has the same code in every version: links sent before are read by it', () => {
  assert.equal(writeCode(CHANGED), '1mhddt9byd565w2vg0026dddt9nxs9ysk3q');
});

test('what is no code of a connection is none', () => {
  const code = writeCode(CHANGED);
  for (const wrong of ['', 'x', code.slice(0, -1), `${code}0`, code.slice(0, 17), code.toUpperCase(), code.replace(/.$/, 'a'), `${code}/2`, writeCode({ ...DIRECT, rides: Array(9).fill(ride('20270108', 720, '4', hbf, erlangen)) })]) assert.equal(readCode(wrong), null, wrong);
  // (cut off anywhere, also where a ride ends: it says of each whether another follows)
  const long = writeCode({ ...DIRECT, rides: [ride('20270108', 665, 's1', null, hbf), ride('20270108', 720, 'u1', null, plaerrer), ride('20270108', 740, 'u2', hbf, erlangen), ride('20270108', 800, '36', null, null)] });
  assert.equal(readCode(long).rides.length, 4);
  for (let length = 0; length < long.length; length++) assert.equal(readCode(long.slice(0, length)), null, String(length));
  // (and none goes on after its last ride)
  assert.equal(readCode(`${writeCode(DIRECT)}${long.slice(17)}`), null);
});

test('stops and lines have codes of their own, spread evenly', () => {
  const codes = Array.from({ length: 20_000 }, (_, i) => codeOf(`stop/halt-${i}`));
  assert.ok(codes.every((code) => Number.isInteger(code) && code >= 0 && code < 30 ** 7));
  assert.equal(new Set(codes).size, codes.length);
  // (of 20,000 with a code of 810,000 about 245 pairs share one)
  const shared = codes.length - new Set(codes.map(shortOf)).size;
  assert.ok(shared > 180 && shared < 310, String(shared));
  const lines = new Set(Array.from({ length: 400 }, (_, i) => lineCode(String(i))));
  // (of 400 lines with a code of 540 about 280 are told apart: beside the minute and the stop it is one more thing to go by)
  assert.ok(lines.size > 260 && [...lines].every((line) => line >= 0 && line < 540), String(lines.size));
});
