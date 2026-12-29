// The clock a time is chosen on where the screen is touched (#470;
// public/clock.js), and what the language says of its hours (public/i18n.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { digitsOf, glided, handOn, joinTime, numberTowards, numbersOn, numberText, pickedAt, readTyped, RINGS, splitTime, typedWhole } from '../public/clock.js';
import { dayHalves, fieldName, loadLanguage } from '../public/i18n.js';

const HALVES = ['AM', 'PM'];
// (where the hand of a clock points at a number of 12, so far from the middle)
const point = (twelfth, far) => [Math.sin((twelfth / 12) * 2 * Math.PI) * far, -Math.cos((twelfth / 12) * 2 * Math.PI) * far];

test('the hours of a clock that goes to 24 stand in two rings, 1 to 12 outside and 13 to 00 inside, in their order', () => {
  const numbers = numbersOn('hour', null, 9);
  assert.deepEqual(numbers.map(({ value }) => value), Array.from({ length: 24 }, (_, hour) => hour));
  const at = (inner) => numbers.filter((one) => one.inner === inner).sort((a, b) => a.at - b.at).map(({ text }) => text).join(' ');
  assert.equal(at(false), '12 1 2 3 4 5 6 7 8 9 10 11');
  assert.equal(at(true), '00 13 14 15 16 17 18 19 20 21 22 23');
});

test('those of a clock that goes to 12 twice a day stand in one, those of the half it is in', () => {
  const numbers = numbersOn('hour', HALVES, 18);
  assert.deepEqual(numbers.map(({ text }) => text).join(' '), '12 1 2 3 4 5 6 7 8 9 10 11');
  assert.deepEqual(numbers.map(({ value }) => value), [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]);
  assert.deepEqual(numbersOn('hour', HALVES, 9).map(({ value }) => value), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
});

test('the minutes stand by fives', () => {
  assert.equal(numbersOn('minute', null, 9).map(({ text }) => text).join(' '), '00 05 10 15 20 25 30 35 40 45 50 55');
});

test('a finger picks what it is on: by where it is around the middle, and the hours of 24 by how far from it', () => {
  assert.equal(pickedAt(...point(6, 0.82), 'hour', null, 9), 6);
  assert.equal(pickedAt(...point(6, 0.54), 'hour', null, 9), 18);
  assert.equal(pickedAt(...point(0, 0.82), 'hour', null, 9), 12);
  assert.equal(pickedAt(...point(0, 0.54), 'hour', null, 9), 0);
  // (a little beside it still, also just before the top)
  assert.equal(pickedAt(...point(11.6, 0.9), 'hour', null, 9), 12);
  assert.equal(pickedAt(...point(11.4, 0.5), 'hour', null, 9), 23);
  // (beyond the edge it is the outer ring)
  assert.equal(pickedAt(...point(3, 1.4), 'hour', null, 9), 3);
  assert.equal(pickedAt(...point(6, 0.54), 'hour', HALVES, 9), 6);
  assert.equal(pickedAt(...point(6, 0.54), 'hour', HALVES, 13), 18);
  // (in the middle it is on none)
  assert.equal(pickedAt(0.05, -0.05, 'hour', null, 9), null);
});

test('a tap picks the minutes by fives, a finger that is moved every one', () => {
  assert.equal(pickedAt(...point(6.4, 0.82), 'minute', null, 9), 30);
  assert.equal(pickedAt(...point(6.4, 0.82), 'minute', null, 9, true), 32);
  assert.equal(pickedAt(...point(11.95, 0.82), 'minute', null, 9, true), 0);
  assert.equal(pickedAt(...point(11.8, 0.82), 'minute', null, 9, true), 59);
});

test('the hand points at what is picked, on its ring, and from one number to the next', () => {
  const { outer, inner } = RINGS;
  assert.deepEqual(handOn('hour', 18, null), { turn: 0.5, far: inner });
  assert.deepEqual(handOn('hour', 12, null), { turn: 0, far: outer });
  assert.deepEqual(handOn('hour', 0, null), { turn: 0, far: inner });
  assert.deepEqual(handOn('hour', 18, HALVES), { turn: 0.5, far: outer });
  assert.deepEqual(handOn('minute', 45, null), { turn: 0.75, far: outer });
  assert.deepEqual(handOn('minute', 33, null), { turn: 0.55, far: outer });
});

test('the hand glides to where it is to be: the short way around, without a leap, not beyond it, and it comes to rest there', () => {
  const way = (from, to, ms = 16, quick = false) => {
    const seen = [from];
    for (let hand = from; hand !== to && seen.length < 200;) seen.push(hand = glided(hand, to, ms, quick));
    return seen;
  };
  const turned = (seen) => seen.slice(1).map(({ turn }, k) => ((turn - seen[k].turn + 1.5) % 1) - 0.5);
  const half = way({ turn: 0.75, far: RINGS.inner }, { turn: 0.25, far: RINGS.outer });
  assert.deepEqual(half.at(-1), { turn: 0.25, far: RINGS.outer });
  // (within half a second, and no more than a twelfth of the way around at once)
  assert.ok(half.length * 16 < 500, String(half.length));
  assert.ok(Math.max(...turned(half).map(Math.abs)) < 1 / 12);
  // (over the top)
  const over = way({ turn: 0.95, far: RINGS.outer }, { turn: 0.05, far: RINGS.outer });
  assert.ok(turned(over).every((by) => by >= 0), 'back the way it came');
  assert.ok(Math.abs(turned(over).reduce((sum, by) => sum + by, 0) - 0.1) < 1e-9);
  assert.ok(half.every(({ far }) => far >= RINGS.inner && far <= RINGS.outer + 1e-9));
  // (as smooth where the frames are further apart, and sooner there for a finger that moves on)
  assert.ok(Math.abs(way({ turn: 0, far: 0.82 }, { turn: 0.25, far: 0.82 }, 16)[6].turn - way({ turn: 0, far: 0.82 }, { turn: 0.25, far: 0.82 }, 32)[3].turn) < 1e-9);
  // (from an hour to the next: nearly all of it within a tenth of a second, and in small steps all the same)
  const next = way({ turn: 0, far: 0.82 }, { turn: 1 / 12, far: 0.82 }, 16, true);
  assert.ok(next.length < way({ turn: 0, far: 0.82 }, { turn: 1 / 12, far: 0.82 }).length * 0.7 && next[7].turn > 0.9 / 12, next.map(({ turn }) => turn).join());
  assert.ok(Math.max(...turned(next)) < 1 / 36);
});

test('a time of day taken apart, put together, and as it stands above the clock', () => {
  assert.deepEqual(splitTime('18:05'), { hour: 18, minute: 5 });
  assert.equal(joinTime({ hour: 7, minute: 5 }), '07:05');
  assert.deepEqual([numberText('hour', 7, null), numberText('hour', 0, null), numberText('minute', 5, null)], ['07', '00', '05']);
  assert.deepEqual([numberText('hour', 7, HALVES), numberText('hour', 0, HALVES), numberText('hour', 18, HALVES)], ['7', '12', '6']);
});

test('the arrow keys go around: the hours of 24, or of the half of the day, and the minutes by fives', () => {
  const to = (part, value, key, halves = null) => numberTowards(part, value, key, halves);
  assert.deepEqual([to('hour', 9, 'ArrowRight'), to('hour', 9, 'ArrowUp'), to('hour', 9, 'ArrowLeft'), to('hour', 23, 'ArrowRight'), to('hour', 0, 'ArrowDown')], [10, 10, 8, 0, 23]);
  assert.deepEqual([to('hour', 11, 'ArrowRight', HALVES), to('hour', 12, 'ArrowLeft', HALVES)], [0, 23]);
  assert.deepEqual([to('minute', 30, 'ArrowRight'), to('minute', 32, 'ArrowRight'), to('minute', 32, 'ArrowLeft'), to('minute', 55, 'ArrowRight'), to('minute', 0, 'ArrowLeft')], [35, 35, 30, 0, 55]);
  assert.equal(to('hour', 9, 'Enter'), null);
});

test('a time that is typed: both numbers, as far as they are ones, in any digits', () => {
  assert.equal(readTyped('18', '32', null, 9), '18:32');
  assert.equal(readTyped('7', '5', null, 9), '07:05');
  assert.deepEqual([readTyped('24', '00', null, 9), readTyped('12', '60', null, 9), readTyped('', '30', null, 9), readTyped('12', '', null, 9)], [null, null, null, null]);
  // (where the clocks go to 12 in the half of the day it is; 18 is one all the same)
  assert.deepEqual([readTyped('6', '30', HALVES, 9), readTyped('6', '30', HALVES, 13), readTyped('12', '00', HALVES, 9), readTyped('12', '00', HALVES, 13), readTyped('18', '30', HALVES, 9)], ['06:30', '18:30', '00:00', '12:00', '18:30']);
  assert.deepEqual([digitsOf('18'), digitsOf('۱۸'), digitsOf('१८'), digitsOf('1a:')], ['18', '18', '18', '1']);
});

test('a number is whole, and the next one is to come, once no other digit can follow it', () => {
  const whole = (part, texts, halves = null) => texts.map((text) => typedWhole(part, text, halves));
  assert.deepEqual(whole('hour', ['1', '2', '3', '09', '18', '27', '']), [false, false, true, true, true, false, false]);
  assert.deepEqual(whole('hour', ['1', '2', '12'], HALVES), [false, true, true]);
  assert.deepEqual(whole('minute', ['3', '5', '6', '32', '71']), [false, false, true, true, false]);
});

test('what a language says of the hours: the halves of the day where its clocks go to 12, and its names of hour and minute', async () => {
  await loadLanguage(null, ['de'], null, null);
  assert.equal(dayHalves(), null);
  assert.deepEqual([fieldName('hour'), fieldName('minute')], ['Stunde', 'Minute']);
  await loadLanguage(null, ['en-US'], null, null);
  assert.deepEqual(dayHalves(), ['AM', 'PM']);
  assert.equal(fieldName('hour'), 'hour');
});
