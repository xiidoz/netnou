// When a list of connections is to leave (#470; public/leave.js), and the
// local times of the area it goes by (localOf and epochOf in public/i18n.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import vm from 'node:vm';
import { digitsOf, glided, handOn, joinTime, numberText, numberTowards, numbersOn, pickedAt, readTyped, RINGS, splitTime, typedWhole } from '../public/clock.js';
import { boardQuery, displayQuery } from '../public/display.js';
import { dayOf, epochOf, formatDayAhead, formatDayDate, formatDayNear, formatMonth, formatMonthName, formatMonthYear, formatNight, formatTime, formatWeekday, formatWholeDate, localOf, nightOf, setTimeZone, weekStart } from '../public/i18n.js';
import { dayInNight, dayMissing, dayTowards, firstArrive, firstLeave, isOver, leaveAt, leaveDays, leaveMonths, leaveOn, leaveWeeks, monthTowards, readWhen, whenOf, whenWritten } from '../public/leave.js';
import * as panel from '../public/panel.js';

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
  // (asked for at a moment by which the first is over: the second; and what is over either way stays the first)
  assert.equal(epochOf('2027-10-31T02:30', at('2027-10-31T00:30:40')), at('2027-10-31T00:30'));
  assert.equal(epochOf('2027-10-31T02:30', at('2027-10-31T01:10')), at('2027-10-31T01:30'));
  assert.equal(epochOf('2027-10-31T02:30', at('2027-10-31T05:00')), at('2027-10-31T00:30'));
  assert.equal(epochOf('2026-12-28T18:00', at('2026-12-29T18:00')), at('2026-12-28T17:00'));
});

test('the address says when a list is to leave, or to be there, or of which night it has the last ones; what is none of these is now', () => {
  assert.equal(readWhen('?leave=2026-12-29T18:00'), 'leave=2026-12-29T18:00');
  // (as some programs write a link)
  assert.equal(readWhen('?lang=de&leave=2026-12-29T18%3A00&board=50'), 'leave=2026-12-29T18:00');
  assert.equal(readWhen('?leave=2028-02-29T00:00'), 'leave=2028-02-29T00:00');
  assert.equal(readWhen('?arrive=2026-12-29T09:00&lang=de'), 'arrive=2026-12-29T09:00');
  assert.equal(readWhen('?last=2026-12-31'), 'last=2026-12-31');
  // (one that has several: the first that says something)
  assert.equal(readWhen('?last=2026-12-31&arrive=x&leave=18:00'), 'last=2026-12-31');
  assert.equal(readWhen('?last=2026-12-31&arrive=2026-12-29T09:00'), 'arrive=2026-12-29T09:00');
  for (const wrong of ['?arrive=', '?arrive=2026-12-29', '?arrive=2026-02-30T10:00', '?last', '?last=2026-12-31T18:00', '?last=20261231', '?last=2027-02-29', '?last=tonight']) assert.equal(readWhen(wrong), null, wrong);
  for (const wrong of ['', '?leave=', '?leave=18:00', '?leave=2026-12-29', '?leave=2026-12-29T24:00', '?leave=2026-12-29T18:60', '?leave=2026-13-01T10:00', '?leave=2026-02-30T10:00', '?leave=2026-12-29T18:00Z', '?leave=2026-12-29T18:00:00', '?leave=x', '?leaves=2026-12-29T18:00']) assert.equal(readWhen(wrong), null, wrong);
});

test('what the address asks for is a moment for the page, or a night, and is written again as it was', () => {
  const now = at('2026-12-28T16:37');
  assert.deepEqual(whenOf('leave=2026-12-29T18:00', now), { kind: 'leave', at: at('2026-12-29T17:00') });
  assert.deepEqual(whenOf('arrive=2026-12-29T09:00', now), { kind: 'arrive', at: at('2026-12-29T08:00') });
  assert.deepEqual(whenOf('last=2026-12-31', now), { kind: 'last', night: '2026-12-31' });
  assert.equal(whenOf(null, now), null);
  // (of a time that comes twice the one that is still to come: epochOf)
  assert.equal(whenOf('leave=2027-10-31T02:30', at('2027-10-31T01:10')).at, at('2027-10-31T01:30'));
  for (const written of ['leave=2026-12-29T18:00', 'arrive=2026-12-29T09:00', 'last=2026-12-31', null]) assert.equal(whenWritten(whenOf(written, now)), written);
  assert.equal(whenWritten(undefined), null);
});

test('a night is of the day it begins on, until five in the morning', () => {
  assert.deepEqual(['2026-12-28T16:37', '2026-12-28T22:59', '2026-12-28T23:00', '2026-12-29T03:59:59', '2026-12-29T04:00'].map((utc) => nightOf(at(utc))), ['2026-12-28', '2026-12-28', '2026-12-28', '2026-12-28', '2026-12-29']);
  assert.equal(nightOf(at('2027-01-01T02:00')), '2026-12-31');
  // (and where the clocks change in it)
  assert.deepEqual([nightOf(at('2027-03-28T02:59')), nightOf(at('2027-03-28T03:00')), nightOf(at('2027-10-31T03:59'))], ['2027-03-27', '2027-03-28', '2027-10-30']);
});

test('a night is said by its two days: tonight, within a week by the weekday, later with its date', () => {
  const now = at('2026-12-28T16:37');
  assert.deepEqual(['2026-12-28', '2026-12-29', '2027-01-01', '2027-01-03', '2027-01-04', '2027-01-08'].map((night) => formatNight(night, now)), ['tonight', 'night Tue to Wed', 'night Fri to Sat', 'night Sun to Mon', 'night Mon, Jan 4 to Tue', 'night Fri, Jan 8 to Sat']);
  // (after midnight it is still that night; and one that is over is no weekday to come)
  assert.deepEqual([formatNight('2026-12-28', at('2026-12-29T01:00')), formatNight('2026-12-29', at('2026-12-29T01:00')), formatNight('2026-12-27', now)], ['tonight', 'night Tue to Wed', 'night Sun, Dec 27 to Mon']);
});

test('"Leave at" begins with the next full half hour', () => {
  const first = (utc) => localOf(firstLeave(at(utc)));
  assert.equal(first('2026-12-28T16:37'), '2026-12-28T18:00');
  assert.equal(first('2026-12-28T16:12:59'), '2026-12-28T17:30');
  // (at one of them the next, as this one is now)
  assert.equal(first('2026-12-28T16:30:20'), '2026-12-28T18:00');
  assert.equal(first('2026-12-28T22:45'), '2026-12-29T00:00');
  // ("Arrive by" an hour after that)
  assert.equal(localOf(firstArrive(at('2026-12-28T16:37'))), '2026-12-28T19:00');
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
  // (the window was open over midnight: what was today is over, and the time is meant for the day it is now)
  assert.equal(localOf(leaveAt('2026-12-28', '08:00', at('2026-12-28T23:01'))), '2026-12-29T08:00');
  assert.equal(localOf(leaveAt('2026-12-28', '00:00', at('2026-12-28T23:01'))), '2026-12-30T00:00');
  // (in the second round of the hour that comes twice, 02:10 by winter time: 02:45 is still to come)
  assert.equal(leaveAt('2027-10-31', '02:45', at('2027-10-31T01:10')), at('2027-10-31T01:45'));
  assert.equal(leaveOn('2027-10-31', '02:45', at('2027-10-31T01:10')), at('2027-10-31T01:45'));
});

test('another day for a time of day: today, where that is over, what one begins with', () => {
  const now = at('2026-12-28T12:37:20'); // 13:37
  assert.equal(localOf(leaveOn('2026-12-30', '08:00', now)), '2026-12-30T08:00');
  assert.equal(localOf(leaveOn('2026-12-28', '18:00', now)), '2026-12-28T18:00');
  assert.equal(localOf(leaveOn('2026-12-28', '13:37', now)), '2026-12-28T13:37');
  assert.equal(localOf(leaveOn('2026-12-28', '08:00', now)), '2026-12-28T14:00');
});

test('a chosen time is over with the minute after it', () => {
  for (const kind of ['leave', 'arrive']) {
    const when = { kind, at: at('2026-12-28T17:00') };
    assert.deepEqual(['16:59:59', '17:00:00', '17:00:59', '17:01:00'].map((time) => isOver(when, at(`2026-12-28T${time}`))), [false, false, false, true]);
  }
  assert.equal(isOver(null, at('2026-12-28T17:00')), false);
  // (a night at five in the morning after it)
  assert.deepEqual(['2026-12-28T17:00', '2026-12-29T03:59', '2026-12-29T04:00'].map((utc) => isOver({ kind: 'last', night: '2026-12-28' }, at(utc))), [false, false, true]);
});

test('the days to choose from: today and all that the timetable has after it, a year at the most', () => {
  const days = leaveDays(at('2026-12-28T16:37'), '20270207');
  assert.deepEqual([days.length, days[0], days[1], days[4], days.at(-1)], [42, '2026-12-28', '2026-12-29', '2027-01-01', '2027-02-07']);
  // (further off than the server takes a question for: SINCE_MAX_S)
  assert.deepEqual([leaveDays(at('2026-12-28T16:37'), '20291211').length, leaveDays(at('2026-12-28T16:37'), '20291211').at(-1)], [366, '2027-12-28']);
  assert.deepEqual(leaveDays(at('2026-12-28T16:37'), '20261230'), ['2026-12-28', '2026-12-29', '2026-12-30']);
  // (a timetable that has run out, or none known of: today at least, and four weeks)
  assert.deepEqual(leaveDays(at('2026-12-28T16:37'), '20261201'), ['2026-12-28']);
  assert.equal(leaveDays(at('2026-12-28T16:37'), null).length, 29);
  // (shortly before midnight, and over the night the clocks change)
  assert.deepEqual(leaveDays(at('2026-12-28T22:59'), '20261229'), ['2026-12-28', '2026-12-29']);
  assert.deepEqual(leaveDays(at('2027-03-27T22:30'), '20270329'), ['2027-03-27', '2027-03-28', '2027-03-29']);
  // (the nights: from the one it is on, which after midnight is that of the day before)
  const nights = (utc) => leaveDays(at(utc), '20261230', nightOf(at(utc)));
  assert.deepEqual([nights('2026-12-28T16:37'), nights('2026-12-29T01:00')], [['2026-12-28', '2026-12-29', '2026-12-30'], ['2026-12-28', '2026-12-29', '2026-12-30']]);
});

test('the calendar: whole weeks from the one of today to that of the last day, the days around these not to be chosen', () => {
  const said = (days, first) => leaveWeeks(days, first).map((week) => week.map(({ day, off }) => `${off ? '-' : ''}${Number(day.slice(8))}`).join(' '));
  // (28 December 2026 is a Monday, 25 January 2027 as well)
  const month = leaveDays(at('2026-12-28T16:37'), '20270125');
  assert.deepEqual(said(month, 1), ['28 29 30 31 1 2 3', '4 5 6 7 8 9 10', '11 12 13 14 15 16 17', '18 19 20 21 22 23 24', '25 -26 -27 -28 -29 -30 -31']);
  assert.deepEqual(leaveWeeks(month, 1)[0][4], { day: '2027-01-01', off: false });
  // (where a week begins with Sunday, and with Saturday)
  assert.deepEqual([said(month, 7)[0], said(month, 7).at(-1)], ['-27 28 29 30 31 1 2', '24 25 -26 -27 -28 -29 -30']);
  assert.deepEqual([said(month, 6)[0], said(month, 6).at(-1)], ['-26 -27 28 29 30 31 1', '23 24 25 -26 -27 -28 -29']);
  // (today alone; and the first day of the week as the last one)
  assert.deepEqual(said(['2026-12-31'], 1), ['-28 -29 -30 31 -1 -2 -3']);
  assert.deepEqual(said(['2027-01-03', '2027-01-04'], 1), ['-28 -29 -30 -31 -1 -2 3', '4 -5 -6 -7 -8 -9 -10']);
});

test('a calendar of more than six weeks has months to go to, each at the week whose last day is in it, and the last one whole', () => {
  const calendar = (until, first = 1) => leaveWeeks(leaveDays(at('2026-12-28T16:37'), until), first);
  const months = (weeks) => leaveMonths(weeks).map(({ month, week }) => `${month} ${weeks[week][0].day.slice(5)}`);
  // (six weeks are all in sight)
  assert.deepEqual([leaveMonths(calendar('20270125')), leaveMonths(calendar('20270207'))], [[], []]);
  assert.deepEqual(months(calendar('20270401')), ['2027-01 12-28', '2027-02 02-01', '2027-03 03-01', '2027-04 03-29']);
  assert.deepEqual(months(calendar('20270401', 7)), ['2027-01 12-27', '2027-02 01-31', '2027-03 02-28', '2027-04 03-28']);
  assert.equal(months(calendar('20271211')).length, 12);
  // (so that the last one can come to the top as well: six weeks from there on, those beyond the timetable not to be chosen)
  const weeks = calendar('20270401');
  assert.deepEqual([weeks.length, weeks.at(-1)[6], weeks.at(-1).every(({ off }) => off)], [19, { day: '2027-05-09', off: true }, true]);
  // (which ends with a month, or where there is as much without them)
  assert.deepEqual([months(calendar('20270331')).at(-1), months(calendar('20270228')).at(-1)], ['2027-03 03-01', '2027-02 02-01']);
});

test('the keys move through the calendar: by days, weeks and four weeks, to the ends of a week, and stay within the days there are', () => {
  const days = leaveDays(at('2026-12-28T16:37'), '20270125');
  const to = (day, key, first = 1, rtl = false) => dayTowards(day, key, days, first, rtl)?.slice(5);
  assert.deepEqual(['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].map((key) => to('2027-01-06', key)), ['01-07', '01-05', '01-13', '12-30', '01-04', '01-10']);
  // (from right to left the next day is on the left)
  assert.deepEqual(['ArrowRight', 'ArrowLeft'].map((key) => to('2027-01-06', key, 6, true)), ['01-05', '01-07']);
  assert.deepEqual([to('2027-01-06', 'Home', 7), to('2027-01-06', 'End', 7)], ['01-03', '01-09']);
  // (beyond the first and the last day there is none: it stays)
  assert.deepEqual([to('2026-12-28', 'ArrowLeft'), to('2026-12-30', 'ArrowUp'), to('2027-01-25', 'ArrowRight'), to('2027-01-20', 'ArrowDown')], ['12-28', '12-30', '01-25', '01-20']);
  // (as far as there are days: four weeks on, and the end of the last week)
  assert.deepEqual([to('2026-12-28', 'PageDown'), to('2027-01-06', 'PageDown'), to('2027-01-20', 'PageUp'), to('2027-01-25', 'End'), to('2026-12-29', 'Home', 7)], ['01-25', '01-25', '12-28', '01-25', '12-28']);
  assert.deepEqual(['Enter', ' ', 'Tab', 'a'].map((key) => dayTowards('2027-01-06', key, days, 1, false)), [null, null, null, null]);
});

test('a key that would go to a day before the first or after the last one says which', () => {
  const days = leaveDays(at('2026-12-28T16:37'), '20270125');
  const missing = (day, key, rtl = false) => dayMissing(day, key, days, rtl);
  assert.deepEqual([missing('2027-01-25', 'ArrowRight'), missing('2027-01-20', 'ArrowDown'), missing('2026-12-28', 'ArrowLeft'), missing('2027-01-25', 'PageDown')], ['2027-01-26', '2027-01-27', '2026-12-27', '2027-02-22']);
  assert.deepEqual([missing('2027-01-25', 'ArrowLeft', true), missing('2027-01-25', 'ArrowRight', true)], ['2027-01-26', null]);
  // (where there is one, and for the keys that stay in their week, or do nothing)
  assert.deepEqual(['ArrowLeft', 'Home', 'End', 'Enter'].map((key) => missing('2027-01-25', key)), [null, null, null, null]);
});

test('the keys move through the months, three in a row, and stay within those there are', () => {
  const to = (which, key, rtl = false) => monthTowards(which, key, 12, rtl);
  assert.deepEqual(['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].map((key) => to(4, key)), [5, 3, 7, 1, 0, 11]);
  assert.deepEqual([to(4, 'ArrowRight', true), to(4, 'ArrowLeft', true)], [3, 5]);
  assert.deepEqual([to(0, 'ArrowLeft'), to(1, 'ArrowUp'), to(11, 'ArrowRight'), to(9, 'ArrowDown')], [0, 1, 11, 9]);
  assert.deepEqual(['Enter', ' ', 'Tab', 'PageDown'].map((key) => to(4, key)), [null, null, null, null]);
});

test('a week begins as where the language of the visitor is at home, else with Monday', () => {
  assert.deepEqual(['de', 'de-DE', 'en-GB', 'en-US', 'he', 'fa', 'pt-BR', 'ru'].map((tag) => weekStart(tag)), [1, 1, 1, 7, 7, 6, 7, 1]);
  // (English chosen on a device in another language is of no country)
  assert.deepEqual([weekStart('en'), weekStart(), weekStart('no language')], [1, 1, 1]);
  // (a browser that does not know, by the one name of it or the other)
  const known = ['getWeekInfo', 'weekInfo'].map((name) => [name, Object.getOwnPropertyDescriptor(Intl.Locale.prototype, name)]).filter(([, how]) => how);
  for (const [name] of known) delete Intl.Locale.prototype[name];
  try { assert.equal(weekStart('en-US'), 1); } finally { for (const [name, how] of known) Object.defineProperty(Intl.Locale.prototype, name, how); }
});

test('a day in the calendar is said with its weekday and month, and the month stands short under its first', () => {
  assert.equal(formatWholeDate(at('2027-01-02T12:00')), 'Saturday, January 2');
  assert.equal(formatMonth(at('2027-01-02T12:00')), 'Jan');
  assert.equal(formatMonthYear(at('2027-06-15T12:00')), 'June 2027');
  assert.equal(formatMonthName(at('2027-06-15T12:00')), 'June');
  assert.equal(formatDayDate(at('2027-01-25T12:00')), 'Mon, Jan 25');
});

test('the day of a time to come, short: none for today, tomorrow, else the weekday with the date', () => {
  const now = at('2026-12-28T16:37');
  assert.equal(formatDayNear(at('2026-12-28T22:59'), now), null);
  assert.equal(formatDayNear(at('2026-12-28T23:00'), now), 'tomorrow');
  assert.equal(formatDayNear(at('2026-12-30T12:00'), now), 'Wed, Dec 30');
  assert.equal(formatDayNear(at('2027-01-25T12:00'), now), 'Mon, Jan 25');
  // (a time that is over, of another day)
  assert.equal(formatDayNear(at('2026-12-27T12:00'), now), 'Sun, Dec 27');
  // (as a heading over what leaves then, today as well, where what leaves before that is above it)
  assert.deepEqual(['2026-12-28T22:59', '2026-12-28T23:00', '2026-12-31T12:00', '2027-01-08T12:00'].map((utc) => formatDayAhead(at(utc), now)), ['today', 'tomorrow', 'Thursday', 'January 8']);
});

test('the days of a list for a night have their names in the nights the clocks change as well', () => {
  // (each night has one leaving in the evening before, one in its last hour, and one in the first of the morning after it)
  const one = (departure) => ({ departure, arrival: departure + 1200, changes: 0, legs: [{ kind: 'ride', trip: `t${departure}`, line: 'S1', mode: 'suburban', to: 'Ziel', from: { station: 'a', name: 'A', platform: '', dep: departure, depDelay: null }, until: { station: 'b', name: 'B', platform: '', arr: departure + 1200, arrDelay: null }, change: null, rideOn: false }] });
  const heads = (night, ...leave) => {
    const list = { now: at(leave[0]) - 60, from: { id: 'a', name: 'A' }, to: { id: 'b', name: 'B' }, connections: leave.map((when) => one(at(when))), also: [], walk: null, later: null, earlier: null, when: { kind: 'last', night }, last: { until: null } };
    const context = { t: (key) => key, lang: 'en', time: formatTime, day: dayOf, night: nightOf, dayAhead: (when) => dayOf(when), dayNear: () => null, list: (all) => all.join(), now: list.now, live: true, change: 3, walk: 10 };
    return [...panel.journeyLists(list, context).map(panel.toHtml).join('').matchAll(/day-head">([^<]*)</g)].map(([, day]) => day);
  };
  // (on 28 March 5:30 is four and a half hours after midnight, on 25 October 4:50 is almost six)
  assert.deepEqual(heads('2027-03-27', '2027-03-27T21:00', '2027-03-28T02:50', '2027-03-28T03:30'), ['2027-03-28']);
  assert.deepEqual(heads('2026-10-24', '2026-10-24T20:00', '2026-10-25T03:50', '2026-10-25T04:30'), ['2026-10-25']);
  assert.deepEqual(heads('2026-10-25', '2026-10-25T03:50', '2026-10-25T19:00'), ['2026-10-24', '2026-10-25']);
});

// ---------- the page (public/app.js) ----------

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const part = (from, to) => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)));
const code = app.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
const NOW = at('2026-12-28T12:37:20'); // 13:37 on the clocks
const EVENING = at('2026-12-28T17:00');
const LEAVE = { kind: 'leave', at: EVENING };
const ARRIVE = { kind: 'arrive', at: EVENING };
const NIGHT = { kind: 'last', night: '2026-12-28' };

/**
 * The parts of app.js that keep what a list of connections is for, with
 * a page around them at the address of that list: its `search` changes as
 * the page writes it.
 */
function listPage({ search = '', selection = {}, fixed = false, ...more } = {}) {
  const page = { now: NOW, asked: 0, loads: 0, location: { pathname: '/stop/a/to/b', search } };
  const context = {
    FIXED: fixed, location: page.location, URLSearchParams, boardQuery, readWhen, whenOf, whenWritten, isOver, now: () => page.now, here: () => page.location.pathname.slice(1),
    state: { board: null, extra: [], lines: [], display: null, change: 3, pace: 5, walk: 10, selection: selection && { type: 'journeys', path: 'stop/a/to/b', data: null, ...selection }, ...more }, leftOut: () => [],
    history: { state: null, replaceState(state, title, address) { [page.location.pathname, page.location.search] = [address.split('?')[0], address.includes('?') ? address.slice(address.indexOf('?')) : '']; } },
    writeAddress: () => { page.display = true; }, panelBody: { scrollTop: 40 }, askAfresh: () => { page.asked += 1; }, mergeConnections: panel.mergeConnections,
    loadSelection: () => { page.loads += 1; }, setTimeout: (run) => { page.wait = run; return 1; }, clearTimeout: () => { page.wait = null; }, panelTimer: null,
    leaveDialog: more.window ?? { open: false }, document: { activeElement: more.focused ? { classList: { contains: (name) => name === more.focused } } : null }, focusNext: null,
  };
  const made = vm.runInNewContext(`${part('/** What a rider has set for connections', '/** Connections that have just come')}${part('/** Connections that have just come', '/**\n * More connections for the open list')}${part('/** What the address of the page asks a list', '// The window')}
({ whenAsked, whenIn, whenHere, writeWhen, passWhen, setWhen, askedWithNow, takeConnections })`, context);
  return Object.assign(page, made, { state: context.state, panelBody: context.panelBody, next: () => context.focusNext });
}
const none = { from: { id: 'a' }, to: { id: 'b' }, connections: [], also: [], later: 9e9 };

test('connections are asked for from the chosen time on, there by it, or as the last of a night; a wall from when one is at the stop', () => {
  const url = (selection, HOME = null) => {
    const asked = new URLSearchParams(vm.runInNewContext(`${part('function selectionUrl(', '\n}')}\n}\nselectionUrl`, { HOME, now: () => NOW, URLSearchParams, placeAsked: String, state: { lines: [] }, setNow: () => ({ change: 3, pace: 5, walk: 10 }) })({ type: 'journeys', start: 'a', goal: 'b', ...selection }).split('?')[1]);
    for (const usual of ['from', 'to', 'change', 'pace', 'walk']) asked.delete(usual);
    return String(asked);
  };
  assert.deepEqual([url({}), url({ when: null }), url({ when: LEAVE }), url({ when: ARRIVE }), url({ when: NIGHT })], ['', '', `since=${EVENING}`, `arrive=${EVENING}`, 'last=20261228']);
  // (those after them from where these end, also after when one has to be there, or in the morning; those before them up to
  // these: of one for when one has to be there only such as are)
  assert.deepEqual([LEAVE, ARRIVE, NIGHT, null].map((when) => url({ when, since: EVENING + 3000 })), Array.from({ length: 4 }, () => `since=${EVENING + 3000}`));
  assert.deepEqual([LEAVE, ARRIVE, NIGHT].map((when) => url({ when, before: EVENING - 3000 })), [`before=${EVENING - 3000}`, `before=${EVENING - 3000}&arrive=${EVENING}`, `before=${EVENING - 3000}`]);
  assert.equal(url({ when: null }, 9), `since=${NOW - 20 + 540}`);
  // (a display that is no wall may be for another time: from when one is at the stop, who leaves home then)
  assert.deepEqual([url({ when: LEAVE }, 9), url({ when: ARRIVE }, 9), url({ when: NIGHT }, 9)], [`since=${EVENING + 540}`, `arrive=${EVENING}`, 'last=20261228']);
});

test('the address of a list says what it is for as it is open; where the page is at another one, as that has it; on a wall nothing', () => {
  const page = listPage({ search: '?board=50&leave=2026-12-28T18:00', selection: { when: LEAVE } });
  assert.deepEqual([page.whenAsked(), page.whenHere()], ['leave=2026-12-28T18:00', 'leave=2026-12-28T18:00']);
  page.state.selection.when = null;
  assert.equal(page.whenHere(), null);
  // (left, or not there yet: its address is another one's)
  for (const more of [{ left: true }, { path: undefined }, { path: 'stop/b/to/a' }]) assert.equal(listPage({ search: '?arrive=2026-12-28T18:00', selection: { when: null, ...more } }).whenHere(), 'arrive=2026-12-28T18:00');
  assert.equal(listPage({ search: '?last=2026-12-28', selection: null }).whenHere(), 'last=2026-12-28');
  assert.equal(listPage({ search: '?last=2026-12-28', selection: null, fixed: true }).whenHere(), null);
  // (what else is open has none)
  assert.deepEqual([{ type: 'station', when: LEAVE }, { type: 'journeys', when: null }, { type: 'journeys', when: LEAVE }, { type: 'journeys', when: ARRIVE }, { type: 'journeys', when: NIGHT }, null].map((one) => page.whenIn(one)), [null, null, 'leave=2026-12-28T18:00', 'arrive=2026-12-28T18:00', 'last=2026-12-28', null]);
  // every address the page writes says it, each with the board and what else is chosen
  const writes = [...code.matchAll(/boardQuery\(([^;]*?)\)[}`;]/g)].map(([, args]) => args).filter((args) => args.includes('state.lines'));
  assert.equal(writes.length, 6);
  for (const args of writes) assert.match(args, /, state\.board, state\.extra, state\.lines, (whenHere\(\)|whenIn\(state\.selection\))$/);
  assert.match(code, /new URL\(`\$\{path\}\$\{boardQuery\(location\.search, state\.board, state\.extra, state\.lines, whenIn\(state\.selection\)\)\}`/);
  assert.match(code, /return displayQuery\(\{ fixed, language, board: [^}]*?, lines: state\.lines, when: whenHere\(\), settings \}, MODES\);/);
  assert.ok(!displayQuery({ fixed: true, language: 'en', when: 'leave=2026-12-28T18:00', settings: { hiddenModes: [] } }, []).includes('leave'));
});

test('a time chosen for the open list is in its address at once, in the same step, and the list begins anew at its top', () => {
  const page = listPage({ search: '?board=50', board: 50, selection: { when: null, over: LEAVE, ran: 8, data: none } });
  page.setWhen(LEAVE);
  assert.deepEqual([page.location.search, page.asked, page.panelBody.scrollTop], ['?board=50&leave=2026-12-28T18:00', 1, 0]);
  const { when, over, ran, unheard } = page.state.selection;
  assert.deepEqual([when, over, ran, unheard], [LEAVE, null, null, true]);
  // (the same again asks for nothing; another kind of the same time does)
  page.setWhen({ ...LEAVE });
  assert.equal(page.asked, 1);
  page.setWhen(ARRIVE);
  assert.deepEqual([page.location.search, page.asked], ['?board=50&arrive=2026-12-28T18:00', 2]);
  page.setWhen(NIGHT);
  page.setWhen({ ...NIGHT });
  assert.deepEqual([page.location.search, page.asked], ['?board=50&last=2026-12-28', 3]);
  page.setWhen(null);
  assert.deepEqual([page.location.search, page.asked, page.state.selection.when], ['?board=50', 4, null]);
  // (before its first answer the page may be at the address it was opened from: that stays as it is)
  const early = listPage({ selection: { path: undefined } });
  early.setWhen(LEAVE);
  assert.deepEqual([early.location.search, early.asked, early.state.selection.when], ['', 1, LEAVE]);
  // (nothing else, nor one that is left)
  for (const selection of [{ type: 'station' }, { left: true }]) { const other = listPage({ selection }); other.setWhen(LEAVE); assert.deepEqual([other.asked, other.location.search], [0, '']); }
  assert.equal(listPage({ selection: null }).setWhen(LEAVE), undefined);
  // (a large board that a display shows has its address written with all of its settings)
  const display = listPage({ display: 'on' });
  display.setWhen(LEAVE);
  assert.equal(display.display, true);
});

test('a list is known by what it was asked for: one for another time begins anew, and says for which it is', () => {
  const page = listPage({ selection: { when: null } });
  const { selection } = page.state;
  assert.equal(page.askedWithNow(selection), page.askedWithNow(selection));
  const take = (answer = {}) => { selection.data = page.takeConnections(selection, { ...none, ...answer }); return [selection.data.when, selection.data.since]; };
  assert.deepEqual(take(), [null, null]);
  for (const when of [LEAVE, ARRIVE, NIGHT]) {
    selection.filled = 3;
    page.setWhen(when);
    assert.notEqual(selection.askedWith, page.askedWithNow(selection));
    // (from when on one sets off, for who starts from where they are: only where that is what one chose)
    assert.deepEqual([take(), selection.filled], [[when, when === LEAVE ? EVENING : null], 0]);
    assert.equal(selection.askedWith, page.askedWithNow(selection));
  }
  // (nor any more once earlier ones were asked for; they stay as the list is asked for again)
  page.setWhen(LEAVE);
  const one = (id, departure) => ({ departure, legs: [{ kind: 'ride', trip: id, from: { station: 1 } }] });
  take({ connections: [one('b', EVENING)], earlier: EVENING });
  selection.data = panel.prependConnections(selection.data, { connections: [one('a', EVENING - 600)], also: [], earlier: null });
  assert.deepEqual([take({ connections: [one('b', EVENING)], earlier: EVENING }), selection.data.connections.length], [[LEAVE, null], 2]);
});

test('once the time one leaves at is over the list goes on from now, says so, and its address asks for no time any more', () => {
  const page = listPage({ search: '?leave=2026-12-28T18:00', selection: { when: LEAVE } });
  const { selection } = page.state;
  selection.data = page.takeConnections(selection, { ...none, connections: [{ departure: 1 }] });
  page.now = EVENING + 59;
  page.passWhen(selection);
  assert.deepEqual([selection.when, selection.over], [LEAVE, undefined]);
  page.now = EVENING + 60;
  page.passWhen(selection);
  assert.deepEqual([selection.when, selection.over, selection.data.when, selection.data.since, selection.data.connections.length, page.location.search, selection.unheard], [null, LEAVE, null, null, 1, '', true]);
  // (what it has is what leaves from now on, and stays until the next answer)
  assert.deepEqual([selection.askedWith, page.wait], [page.askedWithNow(selection), undefined]);
  // (not where the minutes to change were set meanwhile)
  const other = listPage({ selection: { when: LEAVE, askedWith: 'x' } });
  other.now = EVENING + 60;
  other.passWhen(other.state.selection);
  assert.equal(other.state.selection.askedWith, 'x');
  // (while the window is open the rider is still choosing: once it is shut)
  const window = { open: true };
  const chosen = listPage({ selection: { when: LEAVE }, window });
  chosen.now = EVENING + 60;
  chosen.passWhen(chosen.state.selection);
  assert.equal(chosen.state.selection.when, LEAVE);
  window.open = false;
  chosen.passWhen(chosen.state.selection);
  assert.equal(chosen.state.selection.when, null);
  // (the button for now goes with it: the row it was in has the keyboard then, and not what stands in its place)
  const next = (focused) => {
    const keyed = listPage({ selection: { when: LEAVE }, focused });
    keyed.now = EVENING + 60;
    keyed.passWhen(keyed.state.selection);
    return keyed.next();
  };
  assert.deepEqual([next('to-now'), next('swap'), next()], ['when', null, null]);
  // (of what else is open there is none)
  const stop = { type: 'station' };
  page.passWhen(stop);
  assert.deepEqual(stop, { type: 'station' });
  // looked at before it is asked for, and before it is drawn
  assert.match(code, /async function loadSelection\(first = false\) \{\s*const selection = state\.selection;\s*if \(!selection\) return;\s*passWhen\(selection\);/);
  assert.match(code, /function showSelection\(first = false\) \{\s*if \(state\.selection\) passWhen\(state\.selection\);\s*const \{ type, data \} = state\.selection \?\? \{\};/);
  assert.match(code, /passWhen\(state\.selection\);\s*showHeadOf\(state\.selection\);/);
});

test('once the time to be there is over, or the night, the list is asked for anew, from now: what it has was for then', () => {
  for (const [when, search, over] of [[ARRIVE, '?arrive=2026-12-28T18:00', EVENING + 60], [NIGHT, '?last=2026-12-28', at('2026-12-29T04:00')]]) {
    const page = listPage({ search, selection: { when, turn: 4 } });
    const { selection } = page.state;
    selection.data = page.takeConnections(selection, { ...none, connections: [{ departure: 1 }], ...(when === NIGHT && { last: { until: 9e9 } }) });
    page.now = over - 1;
    page.passWhen(selection);
    assert.equal(selection.when, when);
    page.now = over;
    page.passWhen(selection);
    // (quietly there until the others come, an answer to what was asked before is none, and the page asks at once)
    assert.deepEqual([selection.when, selection.over, selection.data.when, page.location.search, selection.unheard, selection.turn], [null, when, null, '', true, 5]);
    assert.notEqual(selection.askedWith, page.askedWithNow(selection));
    page.wait();
    assert.equal(page.loads, 1);
  }
  // (before it has loaded it is asked for as it is opened)
  const early = listPage({ selection: { when: ARRIVE } });
  early.now = EVENING + 60;
  early.passWhen(early.state.selection);
  assert.deepEqual([early.state.selection.when, early.wait], [null, undefined]);
});

test('where the last connection of the night has left the list is the one from now, as the server answered, and says so', () => {
  const window = { open: true };
  const page = listPage({ search: '?last=2026-12-28', selection: { when: NIGHT }, window });
  const { selection } = page.state;
  selection.data = page.takeConnections(selection, { ...none, connections: [{ departure: 1 }], last: { gone: true } });
  // (not under the finger of one who is choosing it just now)
  page.passWhen(selection);
  assert.equal(selection.when, NIGHT);
  window.open = false;
  page.passWhen(selection);
  assert.deepEqual([selection.when, selection.over, selection.data.when, selection.data.connections.length, page.location.search, page.wait], [null, NIGHT, null, 1, '', undefined]);
  assert.equal(selection.askedWith, page.askedWithNow(selection));
  // (that answer was for the night alone: another one that is chosen then is not over by it)
  page.setWhen(ARRIVE);
  page.passWhen(selection);
  assert.equal(selection.when, ARRIVE);
});

test('as the last one listed leaves, what comes then is asked for at once, not with the next question up to a minute later', () => {
  const page = { now: NOW, drawn: 0, asks: 0 };
  const selection = { type: 'journeys', drawnAt: NOW, data: { connections: [{ departure: NOW - 20 }, { departure: NOW + 100 }] } };
  const context = {
    panel: { hidden: false }, state: { selection }, now: () => page.now, staleness: () => 0, dayTurned: () => false, fromHere: ({ data }) => data, connectionsShown: ({ connections }, now) => connections.filter(({ departure }) => departure + 30 > now),
    showSelection: () => { page.drawn += 1; selection.drawnAt = page.now; }, loadSelection: () => { page.asks += 1; selection.asking = {}; page.before = page.drawn; }, Math,
  };
  const { tickTimes } = vm.runInNewContext(`${part('function tickTimes(', '\n}\n')}\n}\n({ tickTimes })`, context);
  const tick = (seconds) => { page.now += seconds; tickTimes(); return [page.drawn, page.asks]; };
  assert.deepEqual([tick(1), tick(10)], [[0, 0], [1, 0]]);
  // (the last of them: asked for, and drawn anew with that it is; then only drawn by the minute)
  assert.deepEqual([tick(120), page.before, tick(1)], [[2, 1], 1, [2, 1]]);
  // (not while an answer is on its way, nor where the connection is lost or the server has no room: those ask again by themselves)
  for (const more of [{ asking: {} }, { failing: true }, { busy: 1 }]) {
    Object.assign(selection, { asking: null, failing: false, busy: 0, drawnAt: NOW }, more);
    Object.assign(page, { now: NOW, asks: 0 });
    assert.equal(tick(200)[1], 0);
  }
  assert.match(code, /loadingEarlier, earlierBusy, ran, when, over, asking: Boolean\(asking\) \};/);
});

test('what is chosen stays as the ends change or are swapped, is read from the address, and is in what is shared', () => {
  assert.match(code, /if \(found\.type === 'journeys'\) \{[\s\S]*?const when = whenOf\(whenAsked\(\), now\(\)\);[\s\S]*?select\('journeys', null, \{ start: found\.from, goal: found\.to, when, /);
  assert.match(code, /const from = list \? list\.from : sheetName\(\);[\s\S]*?select\('journeys', null, \{ \.\.\.ends, when: list\?\.when, from \}\);/);
  assert.match(code, /const \{ start, goal, from, loaded, when \} = state\.selection;\s*stepHeld \|\|= Boolean\(loaded\);\s*select\('journeys', null, \{ start: goal, goal: start, when, from \}\);/);
  assert.match(code, /const when = whenIn\(state\.selection\);\s*const url = new URL\(`\$\{here\(\)\}\$\{when \? `\?\$\{when\}` : ''\}`, document\.baseURI\)\.href;/);
  // (and as the first answer comes the address says it, also where it asked for one that is over)
  assert.match(code, /selection\.path \?\?= here\(\);\s*writeWhen\(selection\);/);
});

test('Back and Forward show a list as held only where their step has its time', () => {
  const held = (search, when, clock = NOW, more = {}) => vm.runInNewContext(`${part('/** What the address of the page asks a list', '/** What the address of the page is to say')}${part('function heldAt(', '\n/**')}heldAt`, {
    FIXED: false, location: { search }, readWhen, whenOf, whenWritten, isOver, now: () => clock, readBoard: () => null, URLSearchParams, choiceValue: (lines) => lines.join(), heldStop: () => null,
    visited: new Map([['stop/a/to/b', { board: null, lines: [], selection: { type: 'journeys', when, ...more } }]]),
  })('stop/a/to/b') !== null;
  assert.deepEqual([held('', null), held('?leave=2026-12-28T18:00', LEAVE), held('?leave=2026-12-28T18:00', null), held('', LEAVE), held('?leave=2026-12-28T18:30', LEAVE)], [true, true, false, false, false]);
  assert.deepEqual([held('?arrive=2026-12-28T18:00', ARRIVE), held('?arrive=2026-12-28T18:00', LEAVE), held('?last=2026-12-28', NIGHT), held('?last=2026-12-29', NIGHT)], [true, false, true, false]);
  // (a time that has passed meanwhile is now: the step below the question where to still has it in its address; so has that of
  // a night whose last one has left)
  assert.deepEqual([held('?leave=2026-12-28T18:00', null, EVENING + 60), held('?leave=2026-12-28T18:00', LEAVE, EVENING + 60), held('?leave=2026-12-28T18:30', null, EVENING + 60)], [true, true, false]);
  assert.deepEqual([held('?last=2026-12-28', null), held('?last=2026-12-28', null, NOW, { over: NIGHT }), held('?last=2026-12-29', null, NOW, { over: NIGHT })], [false, true, false]);
  assert.match(code, /Boolean\(mine\) === Boolean\(selection\.mine\)\s*&& \(selection\.type !== 'journeys' \|\| sameWhen\(selection\)\);/);
  assert.match(code, /if \(shownAtStep\(\) && asked !== Boolean\(history\.state\?\.where\)\) \{\s*writeWhen\(state\.selection\);/);
});

test('from where the visitor is a list for a chosen time has what one who sets off then can reach', () => {
  assert.match(code, /fromPlace\(data, place, \{ pace, walk, now: Math\.max\(now\(\), data\.since \?\? 0\), /);
});

test('an open connection has the other vehicles of its lines on the map within the hour before it leaves, and from then on', () => {
  const make = (now) => vm.runInNewContext(`${part('const gotOff = ', '\n\n/**')}\n${part('const chosenTrips = ', '\n\n/**')}\n${part('const hoursAhead = ', '\n\n/**')}\n${part('function standingOut(', '\n/**')}\n${part('function pickedQuery(', '\n/**')}\n({ standingOut, pickedQuery, state })`, { state: {}, tripsAsked: panel.tripsAsked, connectionLeaves: panel.connectionLeaves, MINUTES_MAX: panel.MINUTES_MAX, now: () => now, GONE_S: 30, VEHICLES_ASKED: 3, URLSearchParams, Set });
  const legs = [{ kind: 'ride', from: { dep: EVENING, depDelay: null }, until: { arr: EVENING + 900, arrDelay: null } }];
  const shown = (now) => {
    const page = make(now);
    page.state.selection = { type: 'connection', id: 'a_20261228.0.2', data: { connection: { legs, departure: EVENING } }, along: [{ id: 'other', from: 0, until: 9e9 }] };
    return [[...page.standingOut(page.state.selection, now)], page.pickedQuery()];
  };
  assert.deepEqual(shown(EVENING - 3661), [['a_20261228'], '&vehicle=a_20261228']);
  assert.deepEqual(shown(EVENING - 3540), [['a_20261228', 'other'], '&vehicle=a_20261228&lines=1']);
  assert.deepEqual(shown(EVENING + 300), [['a_20261228', 'other'], '&vehicle=a_20261228&lines=1']);
  // (a list for another time without any connection: none of those that are under way now; one from now has them all)
  const list = (more) => make(NOW).standingOut({ type: 'journeys', data: {}, ...more }, NOW);
  assert.deepEqual([list({ when: LEAVE })?.size, list({ when: NIGHT, onMap: { trips: [] } })?.size, list({ when: null, onMap: { trips: [] } }), [...list({ when: ARRIVE, onMap: { trips: [['a']] } })]], [0, 0, null, ['a']]);
});

test('a board says that the chosen time has passed as well, on the screen and to a screen reader', () => {
  assert.match(code, /journeysBoardHead\(shown, \{ \.\.\.drawing\(\), without: leftOut\(\), when: state\.selection\?\.when, over: state\.selection\?\.over \}/);
  assert.match(code, /\['\.ran', '\.passed', '\.farther'\]\.map\(\(line\) => panelHead\.querySelector\(line\)/);
});

test('while a list for another time is on its way, or its window is open, a screen reader hears nothing of the one before; then the first of the new one', () => {
  const heard = [];
  const context = {
    state: { board: null, selection: { unheard: true } }, panelHead: { querySelector: () => null }, first: 'U1. Leaves 18:04',
    // (what is in the list, in its order: what is said above it, a connection as it is said, the line at the end of those it is about)
    panelBody: { scrollTop: 0, querySelectorAll: (which) => (context.rows ?? [['.list-note', context.note], ['.row.journey', context.first]]).filter(([name, text]) => text && which.includes(name)).map(([name, textContent]) => ({ textContent, matches: (one) => one.includes(name) })) },
    leaveDialog: { open: true }, travelDialog: { open: false }, journeysContext: () => ({ waiting: context.waiting }), waiting: true, fillPanel() {}, toDom: (node) => node, journeysHead: () => '', notesList: () => '', journeyLists: () => [], showWays() {}, connectionsOnMap: () => [], showEnd() {}, say: (text) => heard.push(text),
  };
  const render = vm.runInNewContext(`${part('function renderJourneys(', '\n/**')}${part('function listHeard(', '\n/**')}renderJourneys`, context);
  const draw = (more = {}, first = false) => { Object.assign(context, more); render({}, first); return heard.splice(0); };
  assert.deepEqual(draw(), []);
  assert.deepEqual(draw({ waiting: false }), []);
  assert.deepEqual(draw({ leaveDialog: { open: false }, waiting: true }), []);
  assert.deepEqual(draw({ waiting: false }), ['U1. Leaves 18:04']);
  assert.deepEqual(draw(), []);
  // (opened: at once, but not into the window)
  assert.deepEqual(draw({}, true), ['U1. Leaves 18:04']);
  assert.deepEqual(draw({ leaveDialog: { open: true } }, true), []);
  assert.deepEqual(draw({ leaveDialog: { open: false } }), ['U1. Leaves 18:04']);
  // (and before it what is said of the time above the list, as that nothing gets there by then)
  assert.deepEqual(draw({ note: 'Nothing gets there by 18:00.' }, true), ['Nothing gets there by 18:00. U1. Leaves 18:04']);
  // (one that is about those at its end: the last of them and what comes then, in a list as well as on a board; or that there is none)
  assert.deepEqual(draw({ rows: [['.row.journey', 'U3. Leaves 00:03.'], ['.row.journey', 'U3. Leaves 00:59.'], ['.rows-end', 'Then nothing until 04:34'], ['.row.journey', 'U2. Leaves 04:34.']] }, true), ['U3. Leaves 00:59. Then nothing until 04:34']);
  assert.deepEqual(draw({ rows: [['.conn', 'U3. Leaves 00:03.'], ['.conn', 'U3. Leaves 00:59.'], ['.end', 'Then nothing until 04:34']] }, true), ['U3. Leaves 00:59. Then nothing until 04:34']);
  assert.deepEqual(draw({ rows: [['.panel-empty.none', 'No connections.']] }, true), ['No connections.']);
});

/** The window in which the time is chosen, with the page around it: what is set (`when`; `leave`, the moment of one to leave at), and what it shows. */
function leaveWindow({ leave = null, when = leave && { kind: 'leave', at: leave }, until = '20270131', type = 'journeys', first = 1, column = 48, touch = false, halves = null, glides = false } = {}) {
  const page = { now: NOW, asked: 0, drawn: 0, focused: null };
  const element = (more = {}) => ({
    hidden: false, handlers: {}, attributes: {}, dataset: {}, className: '', value: '', children: [],
    addEventListener(kind, run) { this.handlers[kind] = run; }, setAttribute(name, value) { this.attributes[name] = String(value); }, removeAttribute(name) { delete this.attributes[name]; }, replaceChildren(...children) { this.children = children; },
    focus() { page.focused = this.dataset.day ?? this.dataset.month ?? this.dataset.value ?? this.name; context.document.activeElement = this; }, select() { page.selected = this.name; }, scrollIntoView() { page.inSight = this.name; },
    // (8 px a letter)
    style: { setProperty(name, value) { this[name] = value; } }, offsetWidth: 200, offsetHeight: 30, clientTop: 1, clientLeft: 1, getBoundingClientRect: () => ({ left: 0, top: 0, width: 344, height: 260 }),
    clientWidth: column, get scrollWidth() { return Math.max(column, this.textContent.length * 8); }, ...more,
  });
  const all = (node) => [node, ...node.children.flatMap((child) => all(child))];
  const build = (tag, { class: name = '', text = '', data = {}, ...attributes } = {}, children = []) => element({ tag, className: name, textContent: text, dataset: data, attributes: Object.fromEntries(Object.entries(attributes).map(([key, value]) => [key, String(value)])), children });
  const nodes = Object.fromEntries(['leave', 'leave-close', 'leave-now', 'leave-later', 'leave-arrive', 'leave-last', 'leave-fields', 'leave-day', 'leave-day-text', 'leave-time-name', 'leave-time-field', 'leave-days', 'leave-months', 'month-back', 'month-name', 'month-name-text', 'month-on', 'month-said', 'leave-weekdays', 'leave-weeks', 'leave-all', 'leave-why', 'leave-time', 'leave-show', 'leave-time-open', 'leave-time-text', 'leave-clock', 'clock-hour', 'clock-minute', 'clock-hour-typed', 'clock-minute-typed', 'clock-halves', 'clock-am', 'clock-pm', 'clock-type', 'clock-dial', 'clock-hand', 'clock-numbers', 'clock-on'].map((name) => [name, element({ name })]));
  // (as index.html has it)
  nodes['leave-days'].hidden = true;
  nodes['leave-all'].hidden = true;
  for (const name of ['leave-clock', 'clock-hour-typed', 'clock-minute-typed']) nodes[name].hidden = true;
  nodes['leave-clock'].classList = { toggle(name, on) { nodes['leave-clock'].className = on ? name : ''; } };
  nodes['clock-on'].classList = nodes['leave-clock'].classList;
  // (a dial of 200 px, its middle at 100)
  Object.assign(nodes['clock-dial'], { getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }), setPointerCapture() {}, contains: (node) => node === nodes['clock-numbers'] });
  nodes['leave-why'].hidden = true;
  nodes['leave-days'].children = ['leave-months', 'leave-weekdays', 'leave-weeks', 'leave-all'].map((name) => nodes[name]);
  nodes['leave-days'].classList = { toggle(name, on) { nodes['leave-days'].className = on ? name : ''; } };
  const box = Object.assign(nodes['leave-weeks'], { scrollTop: 0, classList: { toggle(name, on) { box.className = on ? name : ''; } } });
  Object.defineProperty(box, 'scrollHeight', { get: () => box.children.length * 44 });
  nodes['leave-day'].attributes['aria-expanded'] = 'false';
  nodes['leave-days'].querySelector = (which) => all(nodes['leave-days']).find(({ dataset, attributes }) => (which === '.weeks [tabindex="0"]' ? attributes.tabindex === '0' && dataset.day : which === `[data-day="${dataset.day}"]`)) ?? null;
  const dialog = Object.assign(nodes.leave, { open: false, showModal() { this.open = true; }, close() { if (this.open) { this.open = false; this.handlers.close?.(); } } });
  const context = {
    $: (id) => nodes[id], state: { selection: { type, when }, validUntil: until }, now: () => page.now, closesByClick: (one, button) => { button.handlers.click = () => one.close(); },
    setTimeout: (run) => { page.later = run; return 1; }, clearTimeout: () => { page.later = null; },
    localOf, dayOf, epochOf, nightOf, firstArrive, firstLeave, leaveAt, leaveDays, leaveMonths, leaveOn, leaveWeeks, dayInNight, dayMissing, dayTowards, monthTowards, isOver, formatTime: (epoch) => localOf(epoch).slice(-5), digitsOf, handOn, joinTime, numberText, numberTowards, numbersOn, pickedAt, readTyped, RINGS, splitTime, typedWhole, glided, calmMotion: () => !glides, requestAnimationFrame: (run) => { page.frame = run; return 1; }, cancelAnimationFrame: () => { page.frame = null; }, dayHalves: () => halves, fieldName: (part) => part, touchScreen: { matches: touch }, formatMonthName, formatMonthYear, formatDayDate, formatDayNear, formatNight: (night, now) => (night === nightOf(now) ? 'tonight' : `night of ${night}`), formatMonth, formatWeekday, formatWholeDate, weekStart: () => first, rightToLeft: () => false, firstUp: (text) => text[0].toUpperCase() + text.slice(1), language: 'en', t: (key, { day } = {}) => ({ 'facts.todayMark': 'today', 'departures.tomorrow': 'tomorrow', 'leave.until': `until ${day}.`, 'leave.dayOver': 'over' })[key], el: build,
    setWhen: (value) => { context.state.selection.when = value; page.asked += 1; }, askNow: () => { page.now_ = true; }, showSelection: () => { page.drawn += 1; }, panel: { contains: () => false, focus: () => { page.focused = 'panel'; } }, panelHead: { querySelector: () => element({ name: 'when' }) }, travelDialog: { open: false }, document: {},
  };
  vm.runInNewContext(`${part('const leaveDialog = ', '// ---------- the details as a sheet')}\nObject.assign(page, { openLeave, closeLeave });`, Object.assign(context, { page }));
  // (what the page finds from what is pressed: the nearest one that has it)
  const near = (one) => ({ closest: (which) => (which === '[data-day]' ? one.dataset.day : which === '[data-month]' ? one.dataset.month : one.dataset.grey) === undefined ? null : one });
  const tap = (one) => { dialog.handlers.click?.({}); nodes['leave-days'].handlers.click({ target: near(one) }); };
  return Object.assign(page, {
    dialog, state: context.state,
    set: () => { const chosen = whenWritten(context.state.selection.when ?? null); return chosen?.startsWith('leave=') ? chosen.slice('leave='.length) : chosen; },
    // (the kinds that are pressed, and whether there is a time beside the day)
    kinds: () => ['now', 'later', 'arrive', 'last'].filter((kind) => nodes[`leave-${kind}`].attributes['aria-pressed'] === 'true'), timed: () => !nodes['leave-time-name'].hidden && !nodes['leave-time-field'].hidden,
    press: (id) => { dialog.handlers.click?.({}); nodes[id].handlers.click({}); }, key: (id, key) => nodes[id].handlers.keydown({ key, preventDefault() {} }),
    type: (value) => { nodes['leave-time'].value = value; nodes['leave-time'].handlers.input({}); }, blur: () => nodes['leave-time'].handlers.blur({}),
    // (the clock: whether it is open and what its field says, what stands above the dial and which of the two it is for, where the hand points; a finger on the dial, put down, moved and lifted, by the place of twelve and how far out)
    clock: () => !nodes['leave-clock'].hidden, field: () => (nodes['leave-time'].hidden ? nodes['leave-time-text'].textContent : null),
    above: () => ['hour', 'minute'].map((part) => `${nodes[`clock-${part}`].textContent}${nodes[`clock-${part}`].attributes['aria-pressed'] === 'true' ? '*' : ''}`).join(':'), hand: () => Number(/rotate\((.*)turn\)/.exec(nodes['clock-hand'].style.transform)[1]),
    // (frames of 16 ms, as long as the hand moves or so many: where it was in each)
    frames(most = 200) { const seen = []; while (page.frame && seen.length < most) { const run = page.frame; page.frame = null; run(page.time = (page.time ?? 0) + 16); seen.push(this.hand()); } return seen; },
    numbers: () => nodes['clock-numbers'].children, half: () => (nodes['clock-halves'].hidden ? null : ['am', 'pm'].map((half) => nodes[`clock-${half}`]).filter(({ attributes }) => attributes['aria-pressed'] === 'true').map(({ textContent }) => textContent).join()),
    finger(...places) {
      const seen = this.down(...places);
      this.up(places.at(-1));
      return seen;
    },
    // (and the click that follows a finger, which the window hears of first)
    up(place) { page.at(place, 'pointerup'); dialog.handlers.click({ target: nodes['clock-numbers'] }); nodes['clock-numbers'].handlers.click({ timeStamp: 1001, target: { closest: () => nodes['clock-numbers'].children[0] } }); },
    down(...places) {
      const at = page.at = ([twelfth, far], kind) => nodes['clock-dial'].handlers[kind]({ pointerId: 1, button: 0, timeStamp: 1000, clientX: 100 + 100 * far * Math.sin((twelfth / 6) * Math.PI), clientY: 100 - 100 * far * Math.cos((twelfth / 6) * Math.PI) });
      at(places[0], 'pointerdown');
      return places.slice(1).map((place) => { at(place, 'pointermove'); return this.above(); });
    },
    lost(place) { const event = { pointerId: 1, button: 0, clientX: 100 + 100 * place[1] * Math.sin((place[0] / 6) * Math.PI), clientY: 100 - 100 * place[1] * Math.cos((place[0] / 6) * Math.PI) }; nodes['clock-dial'].handlers.pointerdown(event); nodes['clock-dial'].handlers.pointercancel(event); },
    turn(key) { const event = { key, target: { closest: () => nodes['clock-numbers'].children.find(({ dataset }) => String(dataset.value) === String(page.focused)) }, preventDefault() {} }; nodes['clock-numbers'].handlers.keydown(event); return page.focused; },
    enter() { nodes['clock-numbers'].handlers.click({ timeStamp: 9000, target: { closest: () => nodes['clock-numbers'].children.find(({ dataset }) => String(dataset.value) === String(page.focused)) } }); },
    digits(part, text) { const field = nodes[`clock-${part}-typed`]; field.value = text; field.handlers.input({}); }, leaveDigits: (part) => { context.document.activeElement = null; nodes[`clock-${part}-typed`].handlers.blur({}); }, typed: () => (nodes['clock-hour-typed'].hidden ? null : ['hour', 'minute'].map((part) => nodes[`clock-${part}-typed`].value).join(':')),
    // (the calendar: a tap on a day, a key pressed on the one that has the focus, and what it shows)
    pick(day) { if (nodes['leave-days'].hidden) this.press('leave-day'); tap({ dataset: { day } }); },
    move(key, more = {}) { const event = { key, target: near(all(nodes['leave-days']).find(({ dataset }) => page.focused && [dataset.day, dataset.month].includes(page.focused))), preventDefault() { event.kept = true; }, ...more }; nodes['leave-days'].handlers.keydown(event); return [page.focused, Boolean(event.kept)]; },
    // (the key; and Back on an Android phone, which comes as `cancel` alone. Chrome holds a dialog open against that once only, until something else is pressed)
    escape() { const event = { key: 'Escape', preventDefault() { event.kept = true; } }; dialog.handlers.keydown(event); if (!event.kept) this.back(false); },
    back(holds = true) { const event = { preventDefault() { event.kept = holds; } }; dialog.handlers.cancel(event); if (!event.kept) dialog.close(); },
    calendar: () => !nodes['leave-days'].hidden, expanded: () => nodes['leave-day'].attributes['aria-expanded'], cells: () => all(nodes['leave-days']).filter(({ attributes }) => attributes.role === 'gridcell'), rows: () => all(nodes['leave-days']), weekdays: () => nodes['leave-weekdays'].children.map(({ textContent }) => textContent),
    // (the months above it: which it is at, those the arrows go to, null for none, and the first day at its top)
    months: () => [nodes['leave-months'].hidden ? null : nodes['month-name-text'].textContent, ...['month-back', 'month-on'].map((name) => (nodes[name].attributes['aria-disabled'] === 'true' ? null : nodes[name].attributes['aria-label'])), box.children[Math.round(box.scrollTop / 44)].children.map((cell) => cell.children[0].children[0].textContent)[0]],
    // (all of them in place of the weeks: whether they are open, as they stand there, the one that is shown, and a tap on one)
    allMonths: () => ({ open: !nodes['leave-all'].hidden, expanded: nodes['month-name'].attributes['aria-expanded'], instead: nodes['leave-days'].className, written: nodes['leave-all'].children.map((one) => one.children.map(({ textContent }) => textContent).join(' ')), shown: nodes['leave-all'].children.filter(({ attributes }) => attributes['aria-current']).map(({ dataset }) => dataset.month), tab: nodes['leave-all'].children.filter(({ attributes }) => attributes.tabindex === '0').map(({ dataset }) => dataset.month), names: nodes['leave-all'].children.map(({ attributes }) => attributes['aria-label']) }),
    pickMonth: (month) => tap(nodes['leave-all'].children.find(({ dataset }) => dataset.month === month)), said: () => nodes['month-said'].textContent,
    // (a tap on a grey day, and what is said of it)
    pickGrey: (day) => tap(all(box).find(({ dataset }) => dataset.grey === day)), why: () => (nodes['leave-why'].hidden ? null : nodes['leave-why'].textContent), asked_: () => all(box).filter(({ attributes }) => attributes['aria-describedby'] === 'leave-why').map(({ dataset }) => dataset.day ?? dataset.grey),
    scroll: (px) => { box.scrollTop = px; box.handlers.scroll({}); }, held: () => all(box).find(({ attributes }) => attributes.tabindex === '0').dataset.day,
    shows: () => ({ now: nodes['leave-now'].attributes['aria-pressed'], later: nodes['leave-later'].attributes['aria-pressed'], fields: !nodes['leave-fields'].hidden && !nodes['leave-show'].hidden, day: nodes['leave-day-text'].textContent, time: nodes['leave-time'].value }),
  });
}

test('the window begins with what is chosen: now, or the day and the time', () => {
  const now = leaveWindow();
  now.openLeave();
  assert.equal(now.dialog.open, true);
  assert.deepEqual([now.shows().now, now.shows().later, now.shows().fields], ['true', 'false', false]);
  const later = leaveWindow({ leave: at('2026-12-29T08:15'), until: '20261231' });
  later.openLeave();
  assert.deepEqual(later.shows(), { now: 'false', later: 'true', fields: true, day: 'Tomorrow', time: '09:15' });
  // (the calendar is shut until the day is pressed)
  assert.deepEqual([later.calendar(), later.expanded()], [false, 'false']);
  const further = leaveWindow({ leave: at('2026-12-30T08:15') });
  further.openLeave();
  assert.equal(further.shows().day, 'Wed, Dec 30');
  // (nothing in the box of a list that is gone, as after Back without a connection, is to be opened or changed)
  assert.match(code, /else if \(event\.target\.closest\('\.ends'\) && state\.selection\?\.type !== 'journeys'\) return;\s*else if \(event\.target\.closest\('\.ends \.start'\)\)/);
});

test('"Leave at" begins with the next half hour, and every choice counts at once', () => {
  const page = leaveWindow();
  page.openLeave();
  page.press('leave-later');
  assert.deepEqual([page.set(), page.shows()], ['2026-12-28T14:00', { now: 'false', later: 'true', fields: true, day: 'Today', time: '14:00' }]);
  // (pressed again it stays what it is)
  page.type('18:00');
  page.press('leave-later');
  assert.equal(page.set(), '2026-12-28T18:00');
  page.pick('2026-12-30');
  assert.equal(page.set(), '2026-12-30T18:00');
  // "Leave now" and "Show connections" close it
  page.press('leave-show');
  assert.deepEqual([page.dialog.open, page.set()], [false, '2026-12-30T18:00']);
  page.openLeave();
  page.press('leave-now');
  assert.deepEqual([page.dialog.open, page.set()], [false, null]);
});

test('"Arrive by" begins an hour after that, keeps the time that was chosen to leave at, and gives it back', () => {
  const page = leaveWindow();
  page.openLeave();
  assert.deepEqual(page.kinds(), ['now']);
  page.press('leave-arrive');
  assert.deepEqual([page.set(), page.kinds(), page.timed(), page.shows().day, page.shows().time], ['arrive=2026-12-28T15:00', ['arrive'], true, 'Today', '15:00']);
  // (a day, a time, a time that is over today: as for one to leave at; today after all with what one begins with)
  page.type('18:00');
  assert.equal(page.set(), 'arrive=2026-12-28T18:00');
  page.pick('2026-12-30');
  assert.equal(page.set(), 'arrive=2026-12-30T18:00');
  page.press('leave-later');
  assert.deepEqual([page.set(), page.kinds()], ['2026-12-30T18:00', ['later']]);
  page.press('leave-arrive');
  page.type('08:00');
  page.pick('2026-12-28');
  assert.equal(page.set(), 'arrive=2026-12-28T15:00');
  page.type('09:00');
  assert.deepEqual([page.set(), page.shows().day], ['arrive=2026-12-29T09:00', 'Tomorrow']);
  // (pressed again it asks for nothing)
  const { asked } = page;
  page.press('leave-arrive');
  assert.equal(page.asked, asked);
  page.press('leave-show');
  assert.equal(page.dialog.open, false);
});

test('"Last connection" is of a night: tonight, or that of the day chosen before; it has a day alone', () => {
  const page = leaveWindow({ until: '20270125' });
  page.openLeave();
  page.press('leave-last');
  assert.deepEqual([page.set(), page.kinds(), page.timed(), page.shows().day, page.shows().fields], ['last=2026-12-28', ['last'], false, 'Tonight', true]);
  page.press('leave-day');
  assert.deepEqual([page.focused, page.cells().filter(({ attributes }) => attributes['aria-selected'] === 'true').map(({ dataset }) => dataset.day)], ['2026-12-28', ['2026-12-28']]);
  page.pick('2026-12-31');
  assert.deepEqual([page.set(), page.shows().day, page.calendar(), page.dialog.open], ['last=2026-12-31', 'Night of 2026-12-31', false, true]);
  // (from there to a time: that day, with what one begins with, until one was chosen)
  page.press('leave-later');
  assert.deepEqual([page.set(), page.timed(), page.shows().time], ['2026-12-31T14:00', true, '14:00']);
  page.type('19:30');
  page.press('leave-last');
  assert.equal(page.set(), 'last=2026-12-31');
  page.press('leave-arrive');
  assert.equal(page.set(), 'arrive=2026-12-31T19:30');
  // (a time after midnight is of the night before)
  page.type('02:00');
  page.press('leave-last');
  assert.equal(page.set(), 'last=2026-12-30');
  // (and from that night it is that time again, not the one a day before)
  page.press('leave-arrive');
  assert.equal(page.set(), 'arrive=2026-12-31T02:00');
  // (what was typed for it counts for the day it was: the next one begins there)
  page.press('leave-now');
  assert.deepEqual([page.set(), page.dialog.open], [null, false]);
});

test('after midnight "tonight" is still the night that began the day before, until five', () => {
  const page = leaveWindow();
  page.now = at('2026-12-29T00:10');
  page.openLeave();
  page.press('leave-last');
  page.press('leave-day');
  assert.deepEqual([page.set(), page.shows().day, page.focused, page.cells().find(({ attributes }) => attributes['aria-current'] === 'date').dataset.day], ['last=2026-12-28', 'Tonight', '2026-12-28', '2026-12-28']);
  // (a time that day is over: what one begins with now)
  page.press('leave-later');
  assert.deepEqual([page.set(), page.shows().day], ['2026-12-29T01:30', 'Today']);
  // (and what is typed then is meant for the day it is)
  page.type('09:00');
  assert.equal(page.set(), '2026-12-29T09:00');
  const arrive = leaveWindow({ when: NIGHT });
  arrive.now = at('2026-12-29T00:10');
  arrive.openLeave();
  arrive.press('leave-arrive');
  assert.equal(arrive.set(), 'arrive=2026-12-29T02:30');
});

test('the day opens a calendar of all days the timetable has; one pressed is chosen, and it is shut again', () => {
  const page = leaveWindow({ leave: at('2027-01-02T08:15'), until: '20270125' });
  page.openLeave();
  page.press('leave-day');
  assert.deepEqual([page.calendar(), page.expanded(), page.focused, page.inSight], [true, 'true', '2027-01-02', 'leave-days']);
  const cells = page.cells();
  const which = (name, value) => cells.filter(({ attributes }) => attributes[name] === value).map(({ dataset }) => dataset.day);
  assert.equal(cells.length, 35);
  assert.deepEqual([which('aria-selected', 'true'), which('aria-current', 'date'), which('tabindex', '0')], [['2027-01-02'], ['2026-12-28'], ['2027-01-02']]);
  // (what is said of a day; and those beyond the timetable are there to fill the week, not to be chosen)
  assert.deepEqual([5, 28, 29].map((k) => [cells[k].attributes['aria-label'], cells[k].attributes['aria-disabled'], cells[k].dataset.day]), [['Saturday, January 2', undefined, '2027-01-02'], ['Monday, January 25', undefined, '2027-01-25'], ['Tuesday, January 26', 'true', undefined]]);
  // (its number, and the month under the first day there is of each)
  const written = (cell) => cell.children.flatMap((one) => one.children).map(({ textContent }) => textContent).join(' ');
  assert.deepEqual([0, 1, 4, 5, 28, 29].map((k) => written(cells[k])), ['28 Dec', '29', '1 Jan', '2', '25', '26']);
  assert.deepEqual(page.weekdays(), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  assert.equal(page.rows().filter(({ attributes }) => attributes.role === 'row').length, 5);
  page.pick('2027-01-15');
  assert.deepEqual([page.set(), page.shows().day, page.calendar(), page.expanded(), page.focused, page.dialog.open], ['2027-01-15T09:15', 'Fri, Jan 15', false, 'false', 'leave-day', true]);
  // (pressed again the day shuts it; and beside the days nothing is chosen)
  page.press('leave-day');
  page.pick(undefined);
  assert.deepEqual([page.calendar(), page.set()], [true, '2027-01-15T09:15']);
  page.press('leave-day');
  assert.equal(page.calendar(), false);
  // (where weeks begin with Sunday)
  const sunday = leaveWindow({ leave: EVENING, first: 7 });
  sunday.openLeave();
  sunday.press('leave-day');
  assert.deepEqual([sunday.weekdays()[0], sunday.cells()[1].dataset.day], ['Sun', '2026-12-28']);
});

test('the calendar goes by the keys, one day in the order of Tab, and Escape shuts it before the window', () => {
  const page = leaveWindow({ leave: EVENING, until: '20270125' });
  page.openLeave();
  page.press('leave-day');
  assert.deepEqual([page.move('ArrowRight'), page.move('ArrowDown'), page.move('PageDown'), page.move('ArrowDown')], [['2026-12-29', true], ['2027-01-05', true], ['2027-01-25', true], ['2027-01-25', true]]);
  assert.deepEqual(page.cells().filter(({ attributes }) => attributes.tabindex === '0').map(({ dataset }) => dataset.day), ['2027-01-25']);
  // (nothing is chosen on the way; Enter presses the day as a button; and what the browser does with other keys is its own)
  assert.deepEqual([page.set(), page.move('Enter'), page.move('ArrowUp', { altKey: true }), page.move('ArrowUp', { ctrlKey: true }), page.move('ArrowUp', { metaKey: true })], ['2026-12-28T18:00', ...Array.from({ length: 4 }, () => ['2027-01-25', false])]);
  page.escape();
  assert.deepEqual([page.calendar(), page.dialog.open, page.focused], [false, true, 'leave-day']);
  page.escape();
  assert.equal(page.dialog.open, false);
  // (as Back does)
  page.openLeave();
  page.press('leave-day');
  page.back();
  assert.deepEqual([page.calendar(), page.dialog.open, page.focused], [false, true, 'leave-day']);
  page.back();
  assert.equal(page.dialog.open, false);
  // (left open, it is shut the next time)
  page.openLeave();
  page.press('leave-day');
  page.dialog.close();
  page.openLeave();
  assert.deepEqual([page.calendar(), page.expanded()], [false, 'false']);
});

test('a day of a shared address beyond the timetable: the field names it, the calendar begins at its last day', () => {
  const page = leaveWindow({ leave: at('2027-03-01T08:00'), until: '20261230' });
  page.openLeave();
  assert.equal(page.shows().day, 'Mon, Mar 1');
  page.press('leave-day');
  assert.deepEqual([page.focused, page.cells().length, page.cells().filter(({ attributes }) => attributes['aria-selected'] === 'true').length], ['2026-12-30', 7, 0]);
  // (a window left open over midnight: the day it is now)
  const late = leaveWindow({ leave: EVENING });
  late.openLeave();
  late.now = at('2026-12-29T00:10');
  late.press('leave-day');
  assert.equal(late.focused, '2026-12-29');
});

test('a time that moves to another day moves the day in the open calendar, which stays open', () => {
  const page = leaveWindow({ leave: EVENING });
  page.openLeave();
  page.press('leave-day');
  page.type('08:00');
  assert.deepEqual([page.shows().day, page.calendar(), page.cells().find(({ attributes }) => attributes['aria-selected'] === 'true').dataset.day], ['Tomorrow', true, '2026-12-29']);
});

test('weekdays whose short names are too long for a column stand there by their letters', () => {
  assert.deepEqual([formatWeekday(at('2026-12-28T12:00')), formatWeekday(at('2026-12-28T12:00'), true)], ['Mon', 'M']);
  const names = (column) => { const page = leaveWindow({ leave: EVENING, column }); page.openLeave(); page.press('leave-day'); return page.weekdays().join(' '); };
  assert.deepEqual([names(24), names(23)], ['Mon Tue Wed Thu Fri Sat Sun', 'M T W T F S S']);
});

test('more weeks than have room scroll, with the month above them and an arrow to the ones beside it, and there alone', () => {
  const long = (until) => { const page = leaveWindow({ leave: EVENING, until }); page.openLeave(); page.press('leave-day'); return [page.rows().find(({ name }) => name === 'leave-weeks').className, page.months()[0]]; };
  assert.deepEqual([long('20270125'), long('20270207'), long('20270208'), long('20271211')], [['', null], ['', null], ['more', 'January 2027'], ['more', 'January 2027']]);
  const page = leaveWindow({ leave: EVENING, until: '20270401' });
  page.openLeave();
  page.press('leave-day');
  assert.deepEqual(page.months(), ['January 2027', null, 'February 2027', '28']);
  // (an arrow brings the week with the first of the month to the top, and Tab goes from it to that day)
  page.press('month-on');
  assert.deepEqual([page.months(), page.held()], [['February 2027', 'January 2027', 'March 2027', '1'], '2027-02-01']);
  page.press('month-on');
  page.press('month-on');
  assert.deepEqual([page.months(), page.held()], [['April 2027', 'March 2027', null, '29'], '2027-04-01']);
  // (none further: nothing; and nothing is chosen on the way)
  page.press('month-on');
  assert.deepEqual([page.months()[0], page.set()], ['April 2027', '2026-12-28T18:00']);
  for (let k = 0; k < 4; k += 1) page.press('month-back');
  assert.deepEqual([page.months(), page.held()], [['January 2027', null, 'February 2027', '28'], '2027-01-01']);
  // (scrolled by hand the name follows: the month of the week that is mostly at the top)
  const named = (px) => { page.scroll(px); return page.months()[0]; };
  assert.deepEqual([0, 4 * 44 + 22, 4 * 44 + 23, 9 * 44, 13 * 44, 13 * 44 + 22].map(named), ['January 2027', 'January 2027', 'February 2027', 'March 2027', 'April 2027', 'April 2027']);
});

test('the calendar opens at the month of the day that is chosen, and goes there with a time that moves it', () => {
  const page = leaveWindow({ leave: at('2027-06-12T16:00'), until: '20271211' });
  page.openLeave();
  page.press('leave-day');
  assert.deepEqual([page.months(), page.focused], [['June 2027', 'May 2027', 'July 2027', '31'], '2027-06-12']);
  page.press('month-on');
  page.type('08:00');
  assert.deepEqual([page.set(), page.months()[0]], ['2027-06-12T08:00', 'June 2027']);
});

test('the name of the month opens all months the timetable has, in place of the weeks; one pressed is gone to', () => {
  const page = leaveWindow({ leave: EVENING, until: '20271211' });
  page.openLeave();
  page.press('leave-day');
  assert.deepEqual([page.allMonths().open, page.allMonths().expanded, page.allMonths().instead], [false, 'false', '']);
  page.press('month-name');
  const { open, expanded, instead, written, shown, tab, names } = page.allMonths();
  assert.deepEqual([open, expanded, instead, page.focused], [true, 'true', 'all', '2027-01']);
  // (the year under the first one; the whole name is what a screen reader hears)
  assert.deepEqual(written, ['January 2027', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']);
  assert.deepEqual([shown, tab, names[11]], [['2027-01'], ['2027-01'], 'December 2027']);
  // two taps to December: the weeks are back, with its first day the one the keyboard goes on from; nothing is chosen
  page.pickMonth('2027-12');
  assert.deepEqual([page.allMonths().open, page.allMonths().expanded, page.allMonths().instead, page.months(), page.focused, page.held(), page.calendar(), page.set()], [false, 'false', '', ['December 2027', 'November 2027', null, '29'], '2027-12-01', '2027-12-01', true, '2026-12-28T18:00']);
  // (opened again: the month it is at; and the name pressed once more, or Escape, goes back to the weeks as they were)
  page.press('month-name');
  assert.deepEqual(page.allMonths().shown, ['2027-12']);
  page.press('month-name');
  assert.deepEqual([page.allMonths().open, page.months()[0], page.calendar()], [false, 'December 2027', true]);
  page.press('month-name');
  page.back();
  assert.deepEqual([page.allMonths().open, page.focused, page.calendar(), page.dialog.open], [false, 'month-name', true, true]);
  page.press('month-name');
  page.escape();
  assert.deepEqual([page.allMonths().open, page.focused, page.calendar(), page.dialog.open], [false, 'month-name', true, true]);
  page.escape();
  assert.deepEqual([page.calendar(), page.dialog.open], [false, true]);
  // (left open, the weeks are there the next time)
  page.press('leave-day');
  page.press('month-name');
  page.dialog.close();
  page.openLeave();
  page.press('leave-day');
  assert.equal(page.allMonths().open, false);
});

test('all months: the year under every January, the keys, and a time typed meanwhile', () => {
  const page = leaveWindow({ leave: at('2027-07-01T16:00'), until: '20280630' });
  page.now = at('2027-07-01T11:00');
  page.openLeave();
  page.press('leave-day');
  page.press('month-name');
  assert.deepEqual([page.allMonths().written.length, page.allMonths().written[0], page.allMonths().written[5], page.allMonths().written[6]], [12, 'July 2027', 'December', 'January 2028']);
  assert.deepEqual([page.move('ArrowDown'), page.move('ArrowDown'), page.move('ArrowLeft'), page.move('ArrowUp'), page.move('End'), page.move('ArrowRight')], [['2027-10', true], ['2028-01', true], ['2027-12', true], ['2027-09', true], ['2028-06', true], ['2028-06', true]]);
  assert.deepEqual([page.allMonths().tab, page.move('Enter')], [['2028-06'], ['2028-06', false]]);
  // (a whole year on the month it is now comes twice, each with its year)
  const twice = leaveWindow({ leave: at('2027-09-15T16:00'), until: '20280930' });
  twice.now = at('2027-09-15T11:00');
  twice.openLeave();
  twice.press('leave-day');
  twice.press('month-name');
  assert.deepEqual([0, 3, 4, 11, 12].map((k) => twice.allMonths().written[k]), ['September 2027', 'December', 'January 2028', 'August', 'September 2028']);
  // (the day it is for may be another one now: back to the weeks with it)
  page.type('08:00');
  assert.deepEqual([page.set(), page.allMonths().open, page.months()[0]], ['2027-07-02T08:00', false, 'July 2027']);
});

test('a screen reader hears the month an arrow went to, and none that is only scrolled past', () => {
  const page = leaveWindow({ leave: EVENING, until: '20270401' });
  page.openLeave();
  page.press('leave-day');
  page.press('month-on');
  assert.equal(page.said(), 'February 2027');
  page.scroll(9 * 44);
  assert.deepEqual([page.months()[0], page.said()], ['March 2027', 'February 2027']);
});

test('a grey day says why it is one: the timetable ends before it, or it is over', () => {
  const page = leaveWindow({ leave: EVENING, until: '20270125', first: 7 });
  page.openLeave();
  page.press('leave-day');
  assert.equal(page.why(), null);
  page.pickGrey('2027-01-27');
  // (one full stop, where the date ends with one as well; nothing is chosen, and the calendar stays)
  assert.deepEqual([page.why(), page.asked_(), page.set(), page.calendar()], ['until Mon, Jan 25.', ['2027-01-27'], '2026-12-28T18:00', true]);
  page.pickGrey('2026-12-27');
  assert.deepEqual([page.why(), page.asked_()], ['over', ['2026-12-27']]);
  // it goes by itself, with the next tap anywhere, and as the weeks move
  page.later();
  assert.deepEqual([page.why(), page.asked_()], [null, []]);
  page.pickGrey('2026-12-27');
  page.dialog.handlers.click({});
  assert.equal(page.why(), null);
  page.pickGrey('2026-12-27');
  page.scroll(0);
  assert.equal(page.why(), null);
  page.pickGrey('2026-12-27');
  page.pick('2027-01-04');
  assert.deepEqual([page.why(), page.set()], [null, '2027-01-04T18:00']);
});

test('nothing untrue of a grey day: where the timetable goes further than the calendar, or its last day is not known, nothing', () => {
  const why = (until, grey) => { const page = leaveWindow({ leave: EVENING, until }); page.openLeave(); page.press('leave-day'); page.pickGrey(grey); return page.why(); };
  assert.deepEqual([why('20280630', '2027-12-29'), why(null, '2027-01-26'), why('20271228', '2027-12-29')], [null, null, 'until Tue, Dec 28.']);
  // (a timetable that has run out)
  assert.equal(why('20261220', '2026-12-29'), 'until Sun, Dec 20.');
});

test('the keys say it as well where there is no day to go to', () => {
  const page = leaveWindow({ leave: EVENING, until: '20270125' });
  page.openLeave();
  page.press('leave-day');
  assert.deepEqual([page.move('ArrowLeft'), page.why(), page.asked_()], [['2026-12-28', true], 'over', ['2026-12-28']]);
  assert.deepEqual([page.move('PageDown'), page.why()], [['2027-01-25', true], null]);
  assert.deepEqual([page.move('ArrowRight'), page.why()], [['2027-01-25', true], 'until Mon, Jan 25.']);
  // (Home on a Monday stays as well, but nothing is missing there)
  assert.deepEqual([page.move('Home'), page.why()], [['2027-01-25', true], null]);
});

test('the time field left for a day keeps the days as they are: one pressed the moment before would be another by the time it is let go of', () => {
  const page = leaveWindow({ leave: EVENING, until: '20271211' });
  page.openLeave();
  page.press('leave-day');
  page.press('month-on');
  const cell = page.cells()[9];
  page.blur();
  assert.equal(page.cells()[9], cell);
  assert.equal(page.months()[0], 'February 2027');
});

test('a time typed digit by digit keeps the day it was typed for, though it was over on the way; one that stays over is tomorrow\'s', () => {
  const page = leaveWindow();
  page.openLeave();
  page.press('leave-later');
  // (1, then 19, then 19:3, then 19:30)
  const seen = ['01:00', '19:00', '19:03', '19:30'].map((time) => { page.type(time); return [page.set(), page.shows().day]; });
  assert.deepEqual(seen, [['2026-12-29T01:00', 'Tomorrow'], ['2026-12-28T19:00', 'Today'], ['2026-12-28T19:03', 'Today'], ['2026-12-28T19:30', 'Today']]);
  page.type('08:00');
  assert.deepEqual([page.set(), page.shows()], ['2026-12-29T08:00', { now: 'false', later: 'true', fields: true, day: 'Tomorrow', time: '08:00' }]);
  // (today after all: that time is over, so what one begins with)
  page.pick('2026-12-28');
  assert.deepEqual([page.set(), page.shows().time], ['2026-12-28T14:00', '14:00']);
  // (just before midnight the next half hour is tomorrow's, and what is typed then still today's)
  const late = leaveWindow();
  late.now = at('2026-12-28T22:45');
  late.openLeave();
  late.press('leave-later');
  assert.equal(late.set(), '2026-12-29T00:00');
  late.type('23:50');
  assert.equal(late.set(), '2026-12-28T23:50');
});

test('a time field that is emptied changes nothing, and has the time again once it is left', () => {
  const page = leaveWindow({ leave: EVENING });
  page.openLeave();
  const { asked } = page;
  page.type('');
  assert.deepEqual([page.set(), page.asked, page.shows().time], ['2026-12-28T18:00', asked, '']);
  page.blur();
  assert.equal(page.shows().time, '18:00');
  // (Enter in it shows the connections)
  page.key('leave-time', 'a');
  assert.equal(page.dialog.open, true);
  page.key('leave-time', 'Enter');
  assert.equal(page.dialog.open, false);
});

const OUTER = 0.82;
const INNER = 0.54;

test('where the screen is touched the time opens a clock: the hour is picked on it, then the minutes, and each counts at once', () => {
  const page = leaveWindow({ leave: EVENING, touch: true });
  page.openLeave();
  assert.deepEqual([page.field(), page.clock()], ['18:00', false]);
  page.press('leave-time-open');
  assert.deepEqual([page.clock(), page.above(), page.half(), page.numbers().length, page.typed()], [true, '18*:00', null, 24, null]);
  assert.deepEqual([page.focused, page.inSight], [18, 'leave-clock']);
  page.finger([9, INNER]);
  assert.deepEqual([page.set(), page.field(), page.above(), page.numbers().length], ['2026-12-28T21:00', '21:00', '21:00*', 12]);
  page.finger([6.3, OUTER]);
  assert.deepEqual([page.set(), page.above(), page.clock()], ['2026-12-28T21:30', '21:30*', true]);
  // (back to the hour by the number above the dial)
  page.press('clock-hour');
  assert.deepEqual([page.above(), page.numbers().length], ['21*:30', 24]);
  // (with a mouse and a keyboard the field is typed in, as before)
  const typed = leaveWindow({ leave: EVENING });
  typed.openLeave();
  assert.equal(typed.field(), null);
});

test('a finger moved on the dial picks every minute, and only what it is lifted from is asked for', () => {
  const page = leaveWindow({ leave: EVENING, touch: true });
  page.openLeave();
  page.press('leave-time-open');
  page.press('clock-minute');
  const { asked } = page;
  assert.deepEqual(page.finger([3, OUTER], [4, OUTER], [6.4, OUTER]), ['18:20*', '18:32*']);
  assert.deepEqual([page.set(), page.asked], ['2026-12-28T18:32', asked + 1]);
  // (a finger that the browser takes for itself has picked nothing, and one in the middle of the dial is on no number)
  page.press('clock-hour');
  page.lost([7, INNER]);
  assert.deepEqual([page.set(), page.above(), page.asked], ['2026-12-28T18:32', '18*:32', asked + 1]);
  page.finger([7, INNER], [0, 0.1]);
  assert.equal(page.set(), '2026-12-28T19:32');
});

test('the hand glides to the hour that is tapped, and only then it counts and the minutes take the place of the hours', () => {
  const page = leaveWindow({ leave: EVENING, touch: true, glides: true });
  page.openLeave();
  page.press('leave-time-open');
  // (it is there as the clock opens)
  assert.deepEqual([page.hand(), page.frame], [0.5, undefined]);
  page.finger([9, INNER]);
  assert.deepEqual([page.set(), page.above(), page.numbers().length], ['2026-12-28T18:00', '21*:00', 24]);
  const way = page.frames(4);
  assert.ok(way.every((turn, k) => turn > (way[k - 1] ?? 0.5) && turn < 0.75), way.join());
  assert.equal(page.numbers().length, 24);
  // (tapped again on the way: that hour then)
  page.finger([10, INNER]);
  assert.equal(page.numbers().length, 24);
  const { asked } = page;
  const rest = page.frames();
  assert.deepEqual([page.set(), page.asked, page.above(), page.numbers().length, page.focused], ['2026-12-28T22:00', asked + 1, '22:00*', 12, 0]);
  // (at the hour, and on from there to the minute, over the top)
  assert.ok(rest.some((turn) => Math.abs(turn - 10 / 12) < 0.001), rest.join());
  assert.equal(page.hand(), 0);
  assert.ok(rest.every((turn, k) => { const by = Math.abs(turn - (rest[k - 1] ?? way.at(-1))); return Math.min(by, 1 - by) < 1 / 12; }), rest.join());
});

test('the hand goes from number to number as a finger moves over them, and glides on the way', () => {
  const page = leaveWindow({ leave: EVENING, touch: true, glides: true });
  page.openLeave();
  page.press('leave-time-open');
  page.down([6, INNER], [6.3, INNER], [7.4, INNER]);
  const way = page.frames();
  assert.ok(way.length > 4 && way.every((turn, k) => turn >= (way[k - 1] ?? 0.5) && turn - (way[k - 1] ?? 0.5) < 1 / 36), way.join());
  // (on the number, wherever between two the finger is, and it stays there until the finger is nearer to another one)
  assert.deepEqual([page.above(), page.hand()], ['19*:00', Number((7 / 12).toFixed(4))]);
  page.at([6.6, INNER], 'pointermove');
  assert.deepEqual([page.frames(), page.hand()], [[], Number((7 / 12).toFixed(4))]);
  page.up([6.6, INNER]);
  page.frames();
  assert.equal(page.set(), '2026-12-28T19:00');
  // (the numbers stay the ones they are while the hand is moved over them)
  const [first] = page.numbers();
  page.down([1, OUTER], [2, OUTER], [3.2, OUTER]);
  page.frames();
  assert.deepEqual([page.above(), page.numbers()[0] === first, page.hand()], ['19:16*', true, Number((16 / 60).toFixed(4))]);
  // (lifted on the way it goes on as it was, not beyond the minute)
  page.at([4, OUTER], 'pointermove');
  page.frames(3);
  page.up([4, OUTER]);
  const rest = page.frames();
  assert.ok(rest.length > 0 && rest.every((turn) => turn <= 20 / 60 + 0.0001), rest.join());
  assert.equal(page.set(), '2026-12-28T19:20');
  // (shut on the way, nothing of it is left)
  page.press('leave-time-open');
  page.press('leave-time-open');
  assert.deepEqual([page.hand(), page.above()], [Number((7 / 12).toFixed(4)), '19*:20']);
});

test('what is pressed while the hand is on its way finds the number that was picked: it counts first', () => {
  const picked = (then) => {
    const page = leaveWindow({ leave: EVENING, touch: true, glides: true });
    page.openLeave();
    page.press('leave-time-open');
    page.finger([9, INNER]);
    page.frames(3);
    then(page);
    return page;
  };
  const shown = picked((page) => page.press('leave-show'));
  assert.deepEqual([shown.set(), shown.dialog.open], ['2026-12-28T21:00', false]);
  assert.equal(picked((page) => page.escape()).set(), '2026-12-28T21:00');
  assert.equal(picked((page) => page.back()).set(), '2026-12-28T21:00');
  assert.equal(picked((page) => page.press('leave-arrive')).set(), 'arrive=2026-12-28T21:00');
  const minutes = picked((page) => page.press('clock-minute'));
  assert.deepEqual([minutes.set(), minutes.above()], ['2026-12-28T21:00', '21:00*']);
  // (other details in its place: nothing is left to count for)
  const gone = picked((page) => { page.state.selection = { type: 'stop' }; page.closeLeave(); });
  assert.equal(gone.set(), null);
});

test('the clock keeps the day the time is picked for, though the hour alone was over on the way', () => {
  const page = leaveWindow({ touch: true });
  page.now = at('2026-12-28T17:10');
  page.openLeave();
  page.press('leave-later');
  assert.equal(page.set(), '2026-12-28T18:30');
  page.press('leave-time-open');
  page.press('clock-minute');
  page.finger([1, OUTER]);
  assert.deepEqual([page.set(), page.shows().day], ['2026-12-29T18:05', 'Tomorrow']);
  page.press('clock-hour');
  page.finger([7, INNER]);
  assert.deepEqual([page.set(), page.shows().day], ['2026-12-28T19:05', 'Today']);
});

test('one of the calendar and the clock is open at a time, Escape shuts it before the window, and the last connection has none', () => {
  const page = leaveWindow({ leave: EVENING, touch: true });
  page.openLeave();
  page.press('leave-day');
  page.press('leave-time-open');
  assert.deepEqual([page.calendar(), page.clock()], [false, true]);
  page.press('leave-day');
  assert.deepEqual([page.calendar(), page.clock()], [true, false]);
  page.press('leave-time-open');
  page.escape();
  assert.deepEqual([page.clock(), page.dialog.open, page.focused], [false, true, 'leave-time-open']);
  page.press('leave-time-open');
  page.press('leave-last');
  assert.deepEqual([page.clock(), page.timed()], [false, false]);
  page.press('leave-arrive');
  page.press('leave-time-open');
  page.press('leave-time-open');
  assert.equal(page.clock(), false);
  page.press('leave-time-open');
  page.press('leave-show');
  page.openLeave();
  assert.equal(page.clock(), false);
});

test('the keys go around the dial, one number in the order of Tab, and Enter goes on to the minutes', () => {
  const page = leaveWindow({ leave: EVENING, touch: true });
  page.openLeave();
  page.press('leave-time-open');
  const tab = () => page.numbers().filter(({ attributes }) => attributes.tabindex === '0').map(({ dataset }) => dataset.value);
  assert.deepEqual([page.turn('ArrowRight'), tab(), page.set()], [19, [19], '2026-12-28T19:00']);
  page.enter();
  assert.deepEqual([page.above(), page.focused], ['19:00*', 0]);
  assert.deepEqual([page.turn('ArrowLeft'), page.set()], [55, '2026-12-28T19:55']);
  // (of a minute that does not stand on it the one before)
  page.finger([0, OUTER], [6.4, OUTER]);
  assert.deepEqual([page.set(), tab()], ['2026-12-28T19:32', [30]]);
});

test('the button beside them has the time typed: digits in any script, on from the hour to the minutes, and what is no time changes nothing', () => {
  const page = leaveWindow({ leave: EVENING, touch: true });
  page.openLeave();
  page.press('leave-time-open');
  page.press('clock-type');
  assert.deepEqual([page.typed(), page.focused, page.selected], ['18:00', 'clock-hour-typed', 'clock-hour-typed']);
  page.digits('hour', '2');
  assert.equal(page.focused, 'clock-hour-typed');
  page.digits('hour', '20');
  assert.deepEqual([page.set(), page.focused, page.selected], ['2026-12-28T20:00', 'clock-minute-typed', 'clock-minute-typed']);
  page.digits('minute', '۴۷');
  assert.deepEqual([page.set(), page.typed()], ['2026-12-28T20:47', '20:47']);
  page.digits('minute', '78');
  assert.equal(page.set(), '2026-12-28T20:47');
  page.leaveDigits('minute');
  assert.equal(page.typed(), '20:47');
  // (and back to the dial; opened again it is the dial that comes first)
  page.press('clock-type');
  assert.deepEqual([page.typed(), page.above()], [null, '20*:47']);
  page.press('clock-type');
  page.press('leave-time-open');
  page.press('leave-time-open');
  assert.equal(page.typed(), null);
  // (Enter in it shows the connections)
  page.press('clock-type');
  page.key('clock-minute-typed', 'Enter');
  assert.equal(page.dialog.open, false);
});

test('where the clocks go to 12 twice a day, the half of the day stands beside the time', () => {
  const page = leaveWindow({ leave: EVENING, touch: true, halves: ['AM', 'PM'] });
  page.openLeave();
  page.press('leave-time-open');
  assert.deepEqual([page.above(), page.half(), page.numbers().length], ['6*:00', 'PM', 12]);
  page.finger([9, OUTER]);
  assert.equal(page.set(), '2026-12-28T21:00');
  page.press('clock-am');
  assert.deepEqual([page.set(), page.half()], ['2026-12-29T09:00', 'AM']);
  page.press('clock-pm');
  assert.deepEqual([page.set(), page.half()], ['2026-12-28T21:00', 'PM']);
});

test('as the window closes what waits is asked for at once, the row has the focus and the list is said; other details close it', () => {
  const page = leaveWindow({ leave: EVENING });
  page.openLeave();
  page.dialog.close();
  assert.deepEqual([page.now_, page.focused, page.drawn], [true, 'when', 1]);
  page.openLeave();
  page.closeLeave();
  assert.equal(page.dialog.open, false);
  // (other details took the place of the list: nothing of it)
  const gone = leaveWindow({ type: 'station' });
  gone.openLeave();
  gone.closeLeave();
  assert.deepEqual([gone.now_, gone.drawn], [undefined, 0]);
  // wherever the filter of a stop is closed, so is this; and Escape is for it alone while it is open
  assert.equal(code.match(/closeChoice\(\);\s*closeLeave\(\);/g).length, code.match(/(?<!function )closeChoice\(\)/g).length);
  assert.equal(code.match(/choiceDialog\.open \|\| leaveDialog\.open/g).length, 4);
  assert.match(code, /\[leaveDialog, \$\('leave-handle'\), \$\('leave-title'\)\]/);
  assert.match(code, /for \(const dialog of \[aboutDialog, notesDialog, choiceDialog, leaveDialog, travelDialog, languagesDialog\]\)/);
});

test('the row of the list opens the window, and "Now" takes the time back, with the focus on the row', () => {
  assert.match(code, /else if \(event\.target\.closest\('\.when-open'\)\) openLeave\(\);\s*else if \(event\.target\.closest\('\.to-now'\)\) \{\s*focusNext = 'when';\s*setWhen\(null\);\s*\}/);
  assert.match(code, /state\.validUntil = about\?\.timetable\?\.validUntil \?\? null;/);
});

test('a question that waits for the next change of a setting is asked at once where there is none to come', () => {
  const page = { loads: 0, timers: [] };
  const context = { say() {}, lostSince: () => null, state: { selection: { type: 'journeys', data: {} } }, ofJourney: () => true, travelDialog: { open: false }, showSelection() {}, showHeadOf() {}, loadSelection: () => { page.loads += 1; }, ASK_MS: 300, setTimeout: (run) => page.timers.push(run), clearTimeout: (id) => { delete page.timers[id - 1]; } };
  const { askAfresh, askNow } = vm.runInNewContext(`let askTimer = null;\nlet askWaits = null;\n${part('function askAfresh(', '\n/** Takes the figure')}\n({ askAfresh, askNow })`, context);
  askNow();
  assert.equal(page.loads, 0);
  askAfresh();
  askNow();
  assert.deepEqual([page.loads, page.timers.filter(Boolean).length], [1, 0]);
  askNow();
  assert.equal(page.loads, 1);
  askAfresh();
  page.timers.at(-1)();
  assert.equal(page.loads, 2);
  askNow();
  assert.equal(page.loads, 2);
});
