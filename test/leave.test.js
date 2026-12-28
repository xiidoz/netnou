// When a list of connections is to leave (#470; public/leave.js), and the
// local times of the area it goes by (localOf and epochOf in public/i18n.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import vm from 'node:vm';
import { boardQuery, displayQuery } from '../public/display.js';
import { dayOf, epochOf, formatDayNear, localOf, setTimeZone } from '../public/i18n.js';
import { firstLeave, isOver, leaveAt, leaveDays, leaveOn, readLeave } from '../public/leave.js';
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

// ---------- the page (public/app.js) ----------

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const part = (from, to) => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)));
const code = app.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
const NOW = at('2026-12-28T12:37:20'); // 13:37 on the clocks
const EVENING = at('2026-12-28T17:00');

/**
 * The parts of app.js that keep when a list of connections is to leave, with
 * a page around them at the address of that list: its `search` changes as
 * the page writes it.
 */
function listPage({ search = '', selection = {}, fixed = false, ...more } = {}) {
  const page = { now: NOW, asked: 0, location: { pathname: '/stop/a/to/b', search } };
  const context = {
    FIXED: fixed, location: page.location, URLSearchParams, boardQuery, readLeave, isOver, localOf, epochOf, now: () => page.now, here: () => page.location.pathname.slice(1),
    state: { board: null, extra: [], lines: [], display: null, change: 3, pace: 5, walk: 10, selection: selection && { type: 'journeys', path: 'stop/a/to/b', data: null, ...selection }, ...more },
    history: { state: null, replaceState(state, title, address) { [page.location.pathname, page.location.search] = [address.split('?')[0], address.includes('?') ? address.slice(address.indexOf('?')) : '']; } },
    writeAddress: () => { page.display = true; }, panelBody: { scrollTop: 40 }, askAfresh: () => { page.asked += 1; }, mergeConnections: panel.mergeConnections,
    leaveDialog: more.window ?? { open: false }, document: { activeElement: more.focused ? { classList: { contains: (name) => name === more.focused } } : null }, focusNext: null,
  };
  const made = vm.runInNewContext(`${part('/** The settings that connections are asked', '/** Connections that have just come')}${part('/** Connections that have just come', '/**\n * The next connections after those listed')}${part('/** The time the address of the page asks for', '// The window')}
({ leaveAsked, leaveOf, leaveHere, writeLeave, passLeave, setLeave, askedWithNow, takeConnections })`, context);
  return Object.assign(page, made, { state: context.state, panelBody: context.panelBody, next: () => context.focusNext });
}
const none = { from: { id: 'a' }, to: { id: 'b' }, connections: [], also: [], later: 9e9 };

test('connections are asked for from the chosen time on, and those after them from where these end; a wall from when one is at the stop', () => {
  const url = (selection, HOME = null) => new URLSearchParams(vm.runInNewContext(`${part('function selectionUrl(', '\n}')}\n}\nselectionUrl`, { HOME, now: () => NOW, URLSearchParams, placeAsked: String, state: { change: 3, pace: 5, walk: 10, lines: [] } })({ type: 'journeys', start: 'a', goal: 'b', ...selection }).split('?')[1]).get('since');
  assert.equal(url({}), null);
  assert.equal(url({ leave: null }), null);
  assert.equal(url({ leave: EVENING }), String(EVENING));
  assert.equal(url({ leave: EVENING, since: EVENING + 3000 }), String(EVENING + 3000));
  assert.equal(url({ leave: null }, 9), String(NOW - 20 + 540));
});

test('the address of a list says when it is to leave as it is open; where the page is at another one, as that has it; on a wall nothing', () => {
  const page = listPage({ search: '?board=50&leave=2026-12-28T18:00', selection: { leave: EVENING } });
  assert.deepEqual([page.leaveAsked(), page.leaveHere()], ['2026-12-28T18:00', '2026-12-28T18:00']);
  page.state.selection.leave = null;
  assert.equal(page.leaveHere(), null);
  // (left, or not there yet: its address is another one's)
  for (const more of [{ left: true }, { path: undefined }, { path: 'stop/b/to/a' }]) assert.equal(listPage({ search: '?leave=2026-12-28T18:00', selection: { leave: null, ...more } }).leaveHere(), '2026-12-28T18:00');
  assert.equal(listPage({ search: '?leave=2026-12-28T18:00', selection: null }).leaveHere(), '2026-12-28T18:00');
  assert.equal(listPage({ search: '?leave=2026-12-28T18:00', selection: null, fixed: true }).leaveHere(), null);
  // (what else is open has none)
  assert.deepEqual([{ type: 'station', leave: 1 }, { type: 'journeys', leave: null }, { type: 'journeys', leave: EVENING }, null].map((one) => page.leaveOf(one)), [null, null, '2026-12-28T18:00', null]);
  // every address the page writes says it, each with the board and what else is chosen
  const writes = [...code.matchAll(/boardQuery\(([^;]*?)\)[}`;]/g)].map(([, args]) => args).filter((args) => args.includes('state.lines'));
  assert.equal(writes.length, 6);
  for (const args of writes) assert.match(args, /, state\.board, state\.extra, state\.lines, (leaveHere\(\)|leaveOf\(state\.selection\))$/);
  assert.match(code, /new URL\(`\$\{path\}\$\{boardQuery\(location\.search, state\.board, state\.extra, state\.lines, leaveOf\(state\.selection\)\)\}`/);
  assert.match(code, /return displayQuery\(\{ fixed, language, board: [^}]*?, lines: state\.lines, leave: leaveHere\(\), settings \}, MODES\);/);
  assert.ok(!displayQuery({ fixed: true, language: 'en', leave: '2026-12-28T18:00', settings: { hiddenModes: [] } }, []).includes('leave'));
});

test('a time chosen for the open list is in its address at once, in the same step, and the list begins anew at its top', () => {
  const page = listPage({ search: '?board=50', board: 50, selection: { leave: null, over: 7, ran: 8, data: none } });
  page.setLeave(EVENING);
  assert.deepEqual([page.location.search, page.asked, page.panelBody.scrollTop], ['?board=50&leave=2026-12-28T18:00', 1, 0]);
  const { leave, over, ran, unheard } = page.state.selection;
  assert.deepEqual([leave, over, ran, unheard], [EVENING, null, null, true]);
  // (the same again asks for nothing)
  page.setLeave(EVENING);
  assert.equal(page.asked, 1);
  page.setLeave(null);
  assert.deepEqual([page.location.search, page.asked, page.state.selection.leave], ['?board=50', 2, null]);
  // (before its first answer the page may be at the address it was opened from: that stays as it is)
  const early = listPage({ selection: { path: undefined } });
  early.setLeave(EVENING);
  assert.deepEqual([early.location.search, early.asked, early.state.selection.leave], ['', 1, EVENING]);
  // (nothing else, nor one that is left)
  for (const selection of [{ type: 'station' }, { left: true }]) { const other = listPage({ selection }); other.setLeave(EVENING); assert.deepEqual([other.asked, other.location.search], [0, '']); }
  assert.equal(listPage({ selection: null }).setLeave(EVENING), undefined);
  // (a large board that a display shows has its address written with all of its settings)
  const display = listPage({ display: 'on' });
  display.setLeave(EVENING);
  assert.equal(display.display, true);
});

test('a list is known by the time it was asked for: one for another time begins anew, and says for which it is', () => {
  const page = listPage({ selection: { leave: null } });
  const { selection } = page.state;
  assert.equal(page.askedWithNow(selection), page.askedWithNow(selection));
  assert.equal(page.takeConnections(selection, { ...none }).leave, null);
  selection.filled = 3;
  page.setLeave(EVENING);
  assert.notEqual(selection.askedWith, page.askedWithNow(selection));
  assert.deepEqual([page.takeConnections(selection, { ...none }).leave, selection.filled], [EVENING, 0]);
  assert.equal(selection.askedWith, page.askedWithNow(selection));
});

test('once the chosen time is over the list goes on from now, says so, and its address asks for no time any more', () => {
  const page = listPage({ search: '?leave=2026-12-28T18:00', selection: { leave: EVENING } });
  const { selection } = page.state;
  selection.data = page.takeConnections(selection, { ...none, connections: [{ departure: 1 }] });
  page.now = EVENING + 59;
  page.passLeave(selection);
  assert.deepEqual([selection.leave, selection.over], [EVENING, undefined]);
  page.now = EVENING + 60;
  page.passLeave(selection);
  assert.deepEqual([selection.leave, selection.over, selection.data.leave, selection.data.connections.length, page.location.search, selection.unheard], [null, EVENING, null, 1, '', true]);
  // (what it has is what leaves from now on, and stays until the next answer)
  assert.equal(selection.askedWith, page.askedWithNow(selection));
  // (not where the minutes to change were set meanwhile)
  const other = listPage({ selection: { leave: EVENING, askedWith: 'x' } });
  other.now = EVENING + 60;
  other.passLeave(other.state.selection);
  assert.equal(other.state.selection.askedWith, 'x');
  // (while the window is open the rider is still choosing: once it is shut)
  const window = { open: true };
  const chosen = listPage({ selection: { leave: EVENING }, window });
  chosen.now = EVENING + 60;
  chosen.passLeave(chosen.state.selection);
  assert.equal(chosen.state.selection.leave, EVENING);
  window.open = false;
  chosen.passLeave(chosen.state.selection);
  assert.equal(chosen.state.selection.leave, null);
  // (the button for now goes with it: the row it was in has the keyboard then, and not what stands in its place)
  const next = (focused) => {
    const keyed = listPage({ selection: { leave: EVENING }, focused });
    keyed.now = EVENING + 60;
    keyed.passLeave(keyed.state.selection);
    return keyed.next();
  };
  assert.deepEqual([next('to-now'), next('swap'), next()], ['when', null, null]);
  // (of what else is open there is none)
  const stop = { type: 'station' };
  page.passLeave(stop);
  assert.deepEqual(stop, { type: 'station' });
  // looked at before it is asked for, and before it is drawn
  assert.match(code, /async function loadSelection\(first = false\) \{\s*const selection = state\.selection;\s*if \(!selection\) return;\s*passLeave\(selection\);/);
  assert.match(code, /function showSelection\(first = false\) \{\s*if \(state\.selection\) passLeave\(state\.selection\);\s*const \{ type, data \} = state\.selection \?\? \{\};/);
  assert.match(code, /passLeave\(state\.selection\);\s*showHeadOf\(state\.selection\);/);
});

test('the time stays as the ends change or are swapped, is read from the address, and is in what is shared', () => {
  assert.match(code, /if \(found\.type === 'journeys'\) \{[\s\S]*?const leave = leaveAsked\(\);[\s\S]*?select\('journeys', null, \{ start: found\.from, goal: found\.to, leave: leave && epochOf\(leave, now\(\)\), /);
  assert.match(code, /const from = list \? list\.from : sheetName\(\);[\s\S]*?select\('journeys', null, \{ \.\.\.ends, leave: list\?\.leave, from \}\);/);
  assert.match(code, /const \{ start, goal, from, loaded, leave \} = state\.selection;\s*stepHeld \|\|= Boolean\(loaded\);\s*select\('journeys', null, \{ start: goal, goal: start, leave, from \}\);/);
  assert.match(code, /const leave = leaveOf\(state\.selection\);\s*const url = new URL\(`\$\{here\(\)\}\$\{leave \? `\?leave=\$\{leave\}` : ''\}`, document\.baseURI\)\.href;/);
  // (and as the first answer comes the address says it, also where it asked for one that is over)
  assert.match(code, /selection\.path \?\?= here\(\);\s*writeLeave\(selection\);/);
});

test('Back and Forward show a list as held only where their step has its time', () => {
  const held = (search, leave, clock = NOW) => vm.runInNewContext(`${part('/** The time the address of the page asks for', '/** What the address of the page is to say')}${part('function heldAt(', '\n/**')}heldAt`, {
    FIXED: false, location: { search }, readLeave, localOf, epochOf, isOver, now: () => clock, readBoard: () => null, URLSearchParams, choiceValue: (lines) => lines.join(), heldStop: () => null,
    visited: new Map([['stop/a/to/b', { board: null, lines: [], selection: { type: 'journeys', leave } }]]),
  })('stop/a/to/b') !== null;
  assert.deepEqual([held('', null), held('?leave=2026-12-28T18:00', EVENING), held('?leave=2026-12-28T18:00', null), held('', EVENING), held('?leave=2026-12-28T18:30', EVENING)], [true, true, false, false, false]);
  // (a time that has passed meanwhile is now: the step below the question where to still has it in its address)
  assert.deepEqual([held('?leave=2026-12-28T18:00', null, EVENING + 60), held('?leave=2026-12-28T18:00', EVENING, EVENING + 60), held('?leave=2026-12-28T18:30', null, EVENING + 60)], [true, true, false]);
  assert.match(code, /Boolean\(mine\) === Boolean\(selection\.mine\)\s*&& \(selection\.type !== 'journeys' \|\| sameLeave\(selection\)\);/);
  assert.match(code, /if \(shownAtStep\(\) && asked !== Boolean\(history\.state\?\.where\)\) \{\s*writeLeave\(state\.selection\);/);
});

test('from where the visitor is a list for a chosen time has what one who sets off then can reach', () => {
  assert.match(code, /fromPlace\(data, place, \{ pace, walk, now: Math\.max\(now\(\), data\.leave \?\? 0\), /);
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
});

test('a board says that the chosen time has passed as well, on the screen and to a screen reader', () => {
  assert.match(code, /journeysBoardHead\(shown, \{ \.\.\.drawing\(\), leave: state\.selection\?\.leave, over: state\.selection\?\.over \}/);
  assert.match(code, /\['\.ran', '\.passed', '\.farther'\]\.map\(\(line\) => panelHead\.querySelector\(line\)/);
});

test('while a list for another time is on its way, or its window is open, a screen reader hears nothing of the one before; then the first of the new one', () => {
  const heard = [];
  const context = {
    state: { board: null, selection: { unheard: true } }, panelBody: { scrollTop: 0, querySelector: (which) => (which.includes('journey') ? { textContent: context.first } : null) }, panelHead: { querySelector: () => null }, first: 'U1. Leaves 18:04',
    leaveDialog: { open: true }, journeysContext: () => ({ waiting: context.waiting }), waiting: true, fillPanel() {}, toDom: (node) => node, journeysHead: () => '', notesList: () => '', journeyLists: () => [], showWays() {}, connectionsOnMap: () => [], say: (text) => heard.push(text),
  };
  const render = vm.runInNewContext(`${part('function renderJourneys(', '\n/**')}renderJourneys`, context);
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
});

/** The window in which the time is chosen, with the page around it: what is set (`leave`), and what it shows. */
function leaveWindow({ leave = null, until = '20270131', type = 'journeys' } = {}) {
  const page = { now: NOW, asked: 0, drawn: 0, focused: null };
  const element = (more = {}) => ({ hidden: false, handlers: {}, attributes: {}, value: '', options: [], addEventListener(kind, run) { this.handlers[kind] = run; }, setAttribute(name, value) { this.attributes[name] = value; }, replaceChildren(...options) { this.options = options; }, focus() { page.focused = this.name; }, ...more });
  const nodes = Object.fromEntries(['leave', 'leave-close', 'leave-now', 'leave-later', 'leave-fields', 'leave-day', 'leave-time', 'leave-show'].map((name) => [name, element({ name })]));
  const dialog = Object.assign(nodes.leave, { open: false, showModal() { this.open = true; }, close() { if (this.open) { this.open = false; this.handlers.close?.(); } } });
  const context = {
    $: (id) => nodes[id], state: { selection: { type, leave }, validUntil: until }, now: () => page.now, closesByClick: (one, button) => { button.handlers.click = () => one.close(); },
    localOf, dayOf, epochOf, firstLeave, leaveAt, leaveDays, leaveOn, isOver, formatDayNear, firstUp: (text) => text[0].toUpperCase() + text.slice(1), language: 'en', t: (key) => ({ 'facts.todayMark': 'today', 'departures.tomorrow': 'tomorrow' })[key], el: (tag, { value, text }) => ({ value, text }),
    setLeave: (value) => { context.state.selection.leave = value; page.asked += 1; }, askNow: () => { page.now_ = true; }, showSelection: () => { page.drawn += 1; }, panel: { contains: () => false, focus: () => { page.focused = 'panel'; } }, panelHead: { querySelector: () => element({ name: 'when' }) }, document: {},
  };
  vm.runInNewContext(`${part('const leaveDialog = ', '// ---------- the details as a sheet')}\nObject.assign(page, { openLeave, closeLeave });`, Object.assign(context, { page }));
  return Object.assign(page, {
    dialog, state: context.state,
    set: () => (context.state.selection.leave ? localOf(context.state.selection.leave) : null),
    press: (id) => nodes[id].handlers.click({}), key: (id, key) => nodes[id].handlers.keydown({ key, preventDefault() {} }),
    type: (value) => { nodes['leave-time'].value = value; nodes['leave-time'].handlers.input({}); }, blur: () => nodes['leave-time'].handlers.blur({}),
    pick: (value) => { nodes['leave-day'].value = value; nodes['leave-day'].handlers.change({}); },
    days: () => nodes['leave-day'].options.map(({ text }) => text),
    shows: () => ({ now: nodes['leave-now'].attributes['aria-pressed'], later: nodes['leave-later'].attributes['aria-pressed'], fields: !nodes['leave-fields'].hidden && !nodes['leave-show'].hidden, day: nodes['leave-day'].value, time: nodes['leave-time'].value }),
  });
}

test('the window begins with what is chosen: now, or the day and the time, with the days the timetable has', () => {
  const now = leaveWindow();
  now.openLeave();
  assert.equal(now.dialog.open, true);
  assert.deepEqual([now.shows().now, now.shows().later, now.shows().fields], ['true', 'false', false]);
  const later = leaveWindow({ leave: at('2026-12-29T08:15'), until: '20261231' });
  later.openLeave();
  assert.deepEqual(later.shows(), { now: 'false', later: 'true', fields: true, day: '2026-12-29', time: '09:15' });
  assert.deepEqual(later.days(), ['Today', 'Tomorrow', 'Wed, Dec 30', 'Thu, Dec 31']);
  // (one of a shared address that is further off than these: it as well)
  const far = leaveWindow({ leave: at('2027-03-01T08:00'), until: '20261229' });
  far.openLeave();
  assert.deepEqual([far.days(), far.shows().day], [['Today', 'Tomorrow', 'Mon, Mar 1'], '2027-03-01']);
  // (named by its date, also where the timetable ends today and it comes right after that)
  const ends = leaveWindow({ leave: at('2027-03-01T08:00'), until: '20261228' });
  ends.openLeave();
  assert.deepEqual(ends.days(), ['Today', 'Mon, Mar 1']);
  // (nothing in the box of a list that is gone, as after Back without a connection, is to be opened or changed)
  assert.match(code, /else if \(event\.target\.closest\('\.ends'\) && state\.selection\?\.type !== 'journeys'\) return;\s*else if \(event\.target\.closest\('\.ends \.start'\)\)/);
});

test('"Leave at" begins with the next half hour, and every choice counts at once', () => {
  const page = leaveWindow();
  page.openLeave();
  page.press('leave-later');
  assert.deepEqual([page.set(), page.shows()], ['2026-12-28T14:00', { now: 'false', later: 'true', fields: true, day: '2026-12-28', time: '14:00' }]);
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

test('a time typed digit by digit keeps the day it was typed for, though it was over on the way; one that stays over is tomorrow\'s', () => {
  const page = leaveWindow();
  page.openLeave();
  page.press('leave-later');
  // (1, then 19, then 19:3, then 19:30)
  const seen = ['01:00', '19:00', '19:03', '19:30'].map((time) => { page.type(time); return [page.set(), page.shows().day]; });
  assert.deepEqual(seen, [['2026-12-29T01:00', '2026-12-29'], ['2026-12-28T19:00', '2026-12-28'], ['2026-12-28T19:03', '2026-12-28'], ['2026-12-28T19:30', '2026-12-28']]);
  page.type('08:00');
  assert.deepEqual([page.set(), page.shows()], ['2026-12-29T08:00', { now: 'false', later: 'true', fields: true, day: '2026-12-29', time: '08:00' }]);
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
  assert.match(code, /for \(const dialog of \[aboutDialog, notesDialog, choiceDialog, leaveDialog, languagesDialog\]\)/);
});

test('the row of the list opens the window, and "Now" takes the time back, with the focus on the row', () => {
  assert.match(code, /else if \(event\.target\.closest\('\.when-open'\)\) openLeave\(\);\s*else if \(event\.target\.closest\('\.to-now'\)\) \{\s*focusNext = 'when';\s*setLeave\(null\);\s*\}/);
  assert.match(code, /state\.validUntil = about\?\.timetable\?\.validUntil \?\? null;/);
});

test('a question that waits for the next change of a setting is asked at once where there is none to come', () => {
  const page = { loads: 0, timers: [] };
  const context = { state: { selection: { type: 'journeys', data: {} } }, ofJourney: () => true, showSelection() {}, showHeadOf() {}, loadSelection: () => { page.loads += 1; }, ASK_MS: 300, setTimeout: (run) => page.timers.push(run), clearTimeout: (id) => { delete page.timers[id - 1]; } };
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
