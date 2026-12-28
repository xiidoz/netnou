// When a list of connections is to leave (#470; public/leave.js), and the
// local times of the area it goes by (localOf and epochOf in public/i18n.js).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { epochOf, formatDayNear, localOf, setTimeZone } from '../public/i18n.js';
import { firstLeave, isOver, leaveAt, leaveDays, readLeave } from '../public/leave.js';

// (whatever the zone of the machine: the area's counts)
before(() => setTimeZone('Europe/Berlin'));
after(() => setTimeZone(undefined));
const at = (utc) => Date.parse(`${utc}Z`) / 1000;

test('a time on the clocks of the area is a moment, and back, whatever the zone of the visitor', () => {
  assert.equal(localOf(at('2026-12-28T17:00')), '2026-12-28T18:00');
  assert.equal(epochOf('2026-12-28T18:00'), at('2026-12-28T17:00'));
  assert.equal(epochOf('2027-06-30T00:05'), at('2027-06-29T22:05'));
  assert.equal(localOf(at('2027-06-29T22:05')), '2027-06-30T00:05');
  setTimeZone('America/New_York');
  assert.equal(epochOf('2026-12-28T18:00'), at('2026-12-28T23:00'));
  setTimeZone('Europe/Berlin');
});

test('as the clocks change: an hour that does not exist is as much later, one that comes twice is the first', () => {
  // (28 March 2027: from 02:00 to 03:00)
  assert.equal(localOf(epochOf('2027-03-28T02:30')), '2027-03-28T03:30');
  assert.equal(epochOf('2027-03-28T01:59'), at('2027-03-28T00:59'));
  assert.equal(epochOf('2027-03-28T03:00'), at('2027-03-28T01:00'));
  // (31 October 2027: 02:30 comes at 00:30 and at 01:30 UTC)
  assert.equal(epochOf('2027-10-31T02:30'), at('2027-10-31T00:30'));
  assert.equal(epochOf('2027-10-31T03:00'), at('2027-10-31T02:00'));
  assert.equal(epochOf('2027-10-31T01:59'), at('2027-10-30T23:59'));
});

test('the address says when a list is to leave; what is no such time is none', () => {
  assert.equal(readLeave('?leave=2026-12-29T18:00'), '2026-12-29T18:00');
  // (as some programs write a link)
  assert.equal(readLeave('?lang=de&leave=2026-12-29T18%3A00&board=50'), '2026-12-29T18:00');
  assert.equal(readLeave('?leave=2028-02-29T00:00'), '2028-02-29T00:00');
  for (const wrong of ['', '?leave=', '?leave=18:00', '?leave=2026-12-29', '?leave=2026-12-29T24:00', '?leave=2026-12-29T18:60', '?leave=2026-13-01T10:00', '?leave=2026-02-30T10:00', '?leave=2026-12-29T18:00Z', '?leave=2026-12-29T18:00:00', '?leave=x', '?leaves=2026-12-29T18:00']) assert.equal(readLeave(wrong), null, wrong);
});

test('"Leave at" begins with the next full half hour', () => {
  const first = (utc) => localOf(firstLeave(at(utc)));
  assert.equal(first('2026-12-28T16:37'), '2026-12-28T18:00');
  assert.equal(first('2026-12-28T16:12:59'), '2026-12-28T17:30');
  // (at one of them the next, as this one is now)
  assert.equal(first('2026-12-28T16:30:20'), '2026-12-28T18:00');
  assert.equal(first('2026-12-28T22:45'), '2026-12-29T00:00');
});

test('a time of day on a day; one that is over today is tomorrow\'s, one of another day stays what it is', () => {
  const now = at('2026-12-28T16:37:40'); // 17:37
  const chosen = (day, time) => localOf(leaveAt(day, time, now));
  assert.equal(chosen('2026-12-28', '18:00'), '2026-12-28T18:00');
  assert.equal(chosen('2026-12-28', '08:00'), '2026-12-29T08:00');
  // (this very minute is not over)
  assert.equal(chosen('2026-12-28', '17:37'), '2026-12-28T17:37');
  assert.equal(chosen('2026-12-28', '17:36'), '2026-12-29T17:36');
  assert.equal(chosen('2027-01-02', '08:00'), '2027-01-02T08:00');
  assert.equal(localOf(leaveAt('2026-12-31', '08:00', at('2026-12-31T12:00'))), '2027-01-01T08:00');
});

test('a chosen time is over with the minute after it', () => {
  const leave = at('2026-12-28T17:00');
  assert.deepEqual(['16:59:59', '17:00:00', '17:00:59', '17:01:00'].map((time) => isOver(leave, at(`2026-12-28T${time}`))), [false, false, false, true]);
  assert.equal(isOver(null, at('2026-12-28T17:00')), false);
});

test('the days to choose from: today and four weeks, no further than the timetable', () => {
  const days = leaveDays(at('2026-12-28T16:37'), '20271211');
  assert.deepEqual([days.length, days[0], days[1], days[4], days.at(-1)], [29, '2026-12-28', '2026-12-29', '2027-01-01', '2027-01-25']);
  assert.deepEqual(leaveDays(at('2026-12-28T16:37'), '20261230'), ['2026-12-28', '2026-12-29', '2026-12-30']);
  // (a timetable that has run out, or none known of: today at least, and the four weeks)
  assert.deepEqual(leaveDays(at('2026-12-28T16:37'), '20261201'), ['2026-12-28']);
  assert.equal(leaveDays(at('2026-12-28T16:37'), null).length, 29);
  // (shortly before midnight, and over the night the clocks change)
  assert.deepEqual(leaveDays(at('2026-12-28T22:59'), '20261229'), ['2026-12-28', '2026-12-29']);
  assert.deepEqual(leaveDays(at('2027-03-27T22:30'), '20270329'), ['2027-03-27', '2027-03-28', '2027-03-29']);
});

test('the day of a time to come, short: none for today, tomorrow, else the weekday with the date', () => {
  const now = at('2026-12-28T16:37');
  assert.equal(formatDayNear(at('2026-12-28T22:59'), now), null);
  assert.equal(formatDayNear(at('2026-12-28T23:00'), now), 'tomorrow');
  assert.equal(formatDayNear(at('2026-12-30T12:00'), now), 'Wed, Dec 30');
  assert.equal(formatDayNear(at('2027-01-25T12:00'), now), 'Mon, Jan 25');
  // (a time that is over, of another day)
  assert.equal(formatDayNear(at('2026-12-27T12:00'), now), 'Sun, Dec 27');
});
