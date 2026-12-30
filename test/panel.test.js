// What the details of a stop and of a line list (public/panel.js), as the page
// shows them and the server writes them into the page of an address (#254):
// run as it is, and read as the HTML the server sends.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { t as translate } from '../public/i18n.js';
import en from '../public/locales/en.js';
import { badge, badgeText, hoursText, stopRing, stopSaid, stopSign, tallMark, placeByStops, vehicleSpot, choiceChip, clockOf, delayClass, delayFlag, delayText, departureLists, departuresSub, h, lineHead, lineLists, lineStops, panelHead, stopHeading, toHtml, trackAt, vehicleLabel, waysShown, wholeList, departuresShown, heldDepartures, nextOfWay } from '../public/panel.js';

const NOW = Date.parse('2026-10-23T10:00:00Z') / 1000;
// (times of day and dates in UTC, so that the test reads the same anywhere)
const drawing = (times = 'time', now = NOW) => ({
  t: (key, params) => translate(key, params, en),
  time: (epoch) => new Date(epoch * 1000).toISOString().slice(11, 16),
  day: (epoch) => new Date(epoch * 1000).toISOString().slice(0, 10),
  now,
  times,
});
const html = (nodes) => [nodes].flat().map(toHtml).join('');
const departure = (minutes, more = {}) => ({ trip: `T${minutes}_20261023`, line: 'U1', mode: 'subway', to: 'Langwasser Süd', planned: NOW + minutes * 60, delay: null, platform: '', cancelled: false, warnings: [], ...more });

test('a tree is written as HTML with what it says escaped, and without the attributes it leaves out', () => {
  const node = h('p', { class: 'a"b', title: '<x> & y', hidden: true, 'data-gone': null, 'data-off': false }, 'Tom & Jerry <3', h('span', {}, 4), null, false, ['a', ['b']]);
  assert.equal(toHtml(node), '<p class="a&#34;b" title="&#60;x&#62; &#38; y" hidden>Tom &#38; Jerry &#60;3<span>4</span>ab</p>');
  // the name of a line on the colour of its kind, any other kind as "other"
  assert.equal(toHtml(badge('U1', 'subway')), '<span class="badge" data-mode="subway">U1</span>');
  assert.equal(toHtml(badge('X', 'airship')), '<span class="badge" data-mode="other">X</span>');
  // (what it says, for the map as well)
  assert.deepEqual([badgeText('4', 'tram', drawing()), badgeText('4', 'tram', drawing(), true), badgeText('U1', 'subway', drawing(), true)], ['4', `${en['badge.kind.tram']} 4`, 'U1']);
});

test('all that a list of connections has on the map: its ways, its walks and both of its ends (#438)', () => {
  const from = { lat: 1, lon: 2 }, end = { lat: 3, lon: 4 }, place = { lat: 9, lon: 8 };
  const ways = [{ path: [5, 6, 7, 8], stops: [{ lat: 5.1, lon: 6.1 }, { lat: 7.1, lon: 8.1 }] }], walks = [{ points: [{ lat: 11, lon: 12 }, { lat: 13, lon: 14 }], from }];
  assert.deepEqual(wholeList({ from, to: end }, { ways, walks }), [5, 6, 7, 8, 5.1, 6.1, 7.1, 8.1, 11, 12, 13, 14, 1, 2, 3, 4]);
  // (from where the rider is, that place and not the stop the list is named after, which they may not go to)
  assert.deepEqual(wholeList({ from, to: end, place }, { ways: [], walks: [] }), [9, 8, 3, 4]);
});

test('a clock time without what a language writes around its digits', () => {
  assert.deepEqual(['13:34', '1:34 PM', '1:34\u202fPM', '午後1:34', '13 h 34', '09:05'].map(clockOf), ['13:34', '1:34', '1:34', '1:34', '13 h 34', '09:05']);
});

test('a delay is shown in whole minutes, and its colour is that of what it shows', () => {
  assert.deepEqual([null, -90, -29, 0, 29, 89, 119, 150, 299, 330, 599, 630].map((delay) => [delayText(delay), delayClass(delay)]), [
    ['', 'none'], ['−1', 'early'], ['±0', 'ok'], ['±0', 'ok'], ['±0', 'ok'], ['+1', 'ok'], ['+2', 'minor'], ['+3', 'minor'], ['+5', 'major'], ['+6', 'major'], ['+10', 'severe'], ['+11', 'severe'],
  ]);
});

test('the departures of a stop: a row each that opens its trip, in two lines in the order of a board: line, destination and when it leaves; below, small, the delay and platform', () => {
  const board = { name: 'Plärrer', departures: [departure(4, { delay: 120, platform: '2' }), departure(70, { line: '4', mode: 'tram', to: 'Gibitzenhof' })] };
  // the time it leaves on the right; below the destination the delay as a sum with the planned time, which a screen reader is told is planned
  assert.equal(html(departureLists(board, drawing('time'))), '<ul class="rows departures">'
    + '<li><button type="button" class="row departure times-time" data-trip="T4_20261023"><span class="badge" data-mode="subway">U1</span><span class="name" title="Langwasser Süd">Langwasser Süd</span><span class="details"><span class="delay" data-delay="minor"><span class="planned"><span aria-hidden="true">10:04</span><span class="spoken">planned 10:04 </span></span>+2</span><span class="platform">Plat. 2</span></span><span class="time">10:06</span></button></li>'
    + '<li><button type="button" class="row departure times-time" data-trip="T70_20261023"><span class="badge" data-mode="tram"><span aria-hidden="true">4</span><span class="spoken">tram 4</span></span><span class="name" title="Gibitzenhof">Gibitzenhof</span><span class="details"><span class="delay" data-delay="none"></span><span class="platform"></span></span><span class="time">11:10</span></button></li>'
    + '</ul>');
  // with a 12-hour clock the planned time leaves out "AM", which the time before it says; a screen reader hears it all
  const twelve = new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone: 'UTC' });
  const at = (epoch) => twelve.format(epoch * 1000);
  const english = html(departureLists(board, { ...drawing('time'), time: at }));
  assert.ok(english.includes(`<span class="details"><span class="delay" data-delay="minor"><span class="planned"><span aria-hidden="true">10:04</span><span class="spoken">planned ${at(NOW + 4 * 60)} </span></span>+2</span><span class="platform">Plat. 2</span></span><span class="time">${at(NOW + 6 * 60)}</span>`));
  // on time, "±0" alone where the delays stand (the planned time would say the same); early, a sum with a minus
  const early = html(departureLists({ name: 'Plärrer', departures: [departure(4, { delay: 20 }), departure(5, { delay: -60 })] }, drawing('time')));
  assert.ok(early.includes('<span class="details"><span class="delay" data-delay="ok"><span class="planned"></span>±0</span><span class="platform"></span></span><span class="time">10:04</span>'));
  assert.ok(early.includes('<span class="details"><span class="delay" data-delay="early"><span class="planned"><span aria-hidden="true">10:05</span><span class="spoken">planned 10:05 </span></span>−1</span><span class="platform"></span></span><span class="time">10:04</span>'));
  // in minutes, which the page counts down by themselves: with the delay alone, and beyond the hour the time it leaves
  const minutes = html(departureLists({ ...board, departures: [...board.departures, departure(80, { delay: 180 })] }, drawing('minutes')));
  assert.ok(minutes.includes(`<span class="details"><span class="delay" data-delay="minor">+2</span><span class="platform">Plat. 2</span></span><span class="minutes" data-leaves="${NOW + 6 * 60}" data-far="time">6 min</span>`));
  assert.ok(minutes.includes(`<span class="minutes" data-leaves="${NOW + 70 * 60}" data-far="time">11:10</span>`));
  assert.ok(minutes.includes(`<span class="details"><span class="delay" data-delay="minor">+3</span><span class="platform"></span></span><span class="minutes" data-leaves="${NOW + 83 * 60}" data-far="time">11:23</span>`));
  // both: the minutes on the right, the time it leaves below the destination, and on the right nothing beyond the hour
  const both = html(departureLists(board, drawing('both')));
  assert.ok(both.includes('<span class="details"><span class="time">10:06</span><span class="delay" data-delay="minor"><span class="planned"><span aria-hidden="true">10:04</span><span class="spoken">planned 10:04 </span></span>+2</span><span class="platform">Plat. 2</span></span><span class="minutes" data-leaves'));
  assert.ok(both.includes(`data-far="none"></span></button>`));
  // none
  assert.equal(html(departureLists({ name: 'Plärrer', departures: [] }, drawing())), `<p class="panel-empty">${en['departures.none']}</p>`);
});

test('a departure without a delay reported while delays come in for others has the map\'s question mark, not taken for one on time', () => {
  const board = { name: 'Plärrer', departures: [departure(4, { delay: 0 }), departure(5), departure(6, { cancelled: true })] };
  // in the place of the delay, after the place of the planned time, so that it lines up; a screen reader hears what it means
  const live = html(departureLists(board, { ...drawing('time'), live: true }));
  assert.ok(live.includes(`<span class="details"><span class="delay" data-delay="none"><span class="planned"></span><span aria-hidden="true">?</span><span class="spoken">${en['departures.noDelay']}</span></span>`), live);
  // on time still "±0"; a cancelled one says so, without a question mark
  assert.ok(live.includes('<span class="delay" data-delay="ok"><span class="planned"></span>±0</span>'));
  assert.equal(live.match(/aria-hidden="true">\?</g).length, 1);
  // before the minutes, alone
  assert.ok(html(departureLists(board, { ...drawing('minutes'), live: true })).includes(`<span class="delay" data-delay="none"><span aria-hidden="true">?</span><span class="spoken">${en['departures.noDelay']}</span></span>`));
  // where no delays come in at all, nothing: the status line says so once
  assert.ok(!html(departureLists(board, drawing('time'))).includes('?'));
});

test('where a stop has a number in two kinds, the badges say the kind: a tram 4 and the bus 4 standing in for it are not told apart by colour alone', () => {
  const board = { name: 'Plärrer', today: { twoKinds: ['4'] }, departures: [departure(4), departure(5, { line: '4', mode: 'tram', to: 'Gibitzenhof' }), departure(6, { line: '4', mode: 'bus', to: 'Gibitzenhof' }), departure(7, { line: '36', mode: 'bus', to: 'Doku-Zentrum' })] };
  const out = html(departureLists(board, drawing('time')));
  // the short name of the kind before the number; a screen reader hears the kind in full
  assert.ok(out.includes('<span class="badge" data-mode="tram"><span aria-hidden="true">Tram 4</span><span class="spoken">tram 4</span></span>'), out);
  assert.ok(out.includes('<span class="badge" data-mode="bus"><span aria-hidden="true">Bus 4</span><span class="spoken">bus 4</span></span>'));
  // a number the stop has in one kind alone, said with its kind; a name with its letters as it is
  assert.ok(out.includes('<span class="badge" data-mode="bus"><span aria-hidden="true">36</span><span class="spoken">bus 36</span></span>'));
  assert.ok(out.includes('<span class="badge" data-mode="subway">U1</span>'));
  // so too where only the departures show both, as one after midnight of the next day's lines
  assert.ok(html(departureLists({ ...board, today: null }, drawing('time'))).includes('<span aria-hidden="true">Bus 4</span>'));
  // a name that begins with the short name of its kind has it once: a bus U1 standing in for the U-Bahn is "Bus U1", the U-Bahn "U1"
  const u1 = html(departureLists({ name: 'Plärrer', today: { twoKinds: ['U1'] }, departures: [departure(4), departure(5, { mode: 'bus' })] }, drawing('time')));
  assert.ok(u1.includes('<span class="badge" data-mode="subway"><span aria-hidden="true">U1</span><span class="spoken">U-Bahn U1</span></span>'), u1);
  assert.ok(u1.includes('<span class="badge" data-mode="bus"><span aria-hidden="true">Bus U1</span><span class="spoken">bus U1</span></span>'));
  // a kind the page has no name of is a line
  const other = html(departureLists({ name: 'Plärrer', departures: [departure(4, { line: '4', mode: 'tram' }), departure(5, { line: '4', mode: 'gondola' })] }, drawing('time')));
  assert.ok(other.includes(`<span class="badge" data-mode="other"><span aria-hidden="true">${en['badge.kind.other']} 4</span><span class="spoken">${en['address.kind.other']} 4</span></span>`), other);
  // the link to a line says it as a rider does
  assert.ok(html(lineLists({ lines: [{ name: '4', mode: 'tram', agency: 'VAG', at: [49.44, 11.06], path: 'line/vag/tram/4', ways: [] }] }, drawing())).includes('aria-label="To line tram 4" title="To line tram 4"'));
});

test('a departure that is cancelled says so, and one with something wrong with it has the sign of a warning that says what', () => {
  const warned = departure(5, { warnings: [{ title: null, text: 'Signal failure', severity: 'warning' }] });
  const board = { name: 'Plärrer', departures: [warned, departure(8, { cancelled: true, platform: '1' })] };
  const out = html(departureLists(board, drawing('time')));
  // every row of a list with a warning keeps the place of its sign
  assert.ok(out.startsWith('<ul class="rows departures signed">'));
  assert.ok(out.includes('<span class="late"><span class="delay" data-delay="none"></span><svg class="icon sign" viewBox="0 0 24 24" role="img" aria-label="Warning: Signal failure" data-said="Signal failure"><path d="'));
  assert.ok(out.includes(`<button type="button" class="row departure times-time cancelled" data-trip="T8_20261023"><span class="badge" data-mode="subway">U1</span><span class="name" title="Langwasser Süd">Langwasser Süd</span><span class="details"><span class="late"><span class="delay"></span></span><span class="platform">${en['departures.cancelled']}</span></span><span class="time">10:08</span></button>`));
});

test('where the next day begins among the departures, a line says so between two lists', () => {
  // ten to midnight: one today, then two of tomorrow
  const late = Date.parse('2026-10-23T23:50:00Z') / 1000;
  const board = { name: 'Plärrer', departures: [5, 15, 25].map((minutes) => ({ ...departure(minutes), planned: late + minutes * 60 })) };
  const parts = departureLists(board, drawing('time', late));
  assert.deepEqual(parts.map((node) => node.tag), ['ul', 'h2', 'ul']);
  assert.equal(toHtml(parts[1]), `<h2 class="rows-head day-head">${en['departures.tomorrow']}</h2>`);
  assert.deepEqual(parts.map((node) => node.children.length), [1, 1, 2]);
});

test('a departure that has left goes from the lists 30 s after it left, as the next answer of the server would take it', () => {
  // (at 10:00: the one of 09:59:29 has left; the one of 09:59:30 is just within; one of 09:59 two minutes late leaves at 10:01)
  const board = { name: 'Plärrer', departures: [departure(-31 / 60), departure(-1 / 2), departure(-1, { delay: 120 }), departure(3)] };
  const trips = (out) => [...out.matchAll(/data-trip="T([-\d.e]+)_/g)].map((match) => Number(match[1]));
  assert.deepEqual(trips(html(departureLists(board, drawing('minutes')))), [-1 / 2, -1, 3]);
  // where all have left: no departures in the next 24 hours, as far as it knows; where the connection is lost, it does not
  // know: more once it is back, alone, and after the last one it holds (it holds those of its last answer alone)
  const gone = { name: 'Plärrer', departures: [departure(-2)] };
  const whenBack = `<p class="panel-empty when-back">${en['departures.whenBack']}</p>`;
  assert.equal(html(departureLists(gone, drawing('minutes'))), `<p class="panel-empty">${en['departures.none']}</p>`);
  assert.equal(html(departureLists(gone, { ...drawing('minutes'), lost: true })), whenBack);
  assert.ok(html(departureLists(board, { ...drawing('minutes'), lost: true })).endsWith(`</ul>${whenBack}`));
  // of all lines, a way whose next departure has left rests until the server says which is next: not "not in 24 h"
  const u1 = { name: 'U1', mode: 'subway', agency: 'VAG', at: [49.45, 11.07], path: 'line/vag/subway/u1', ways: [{ to: 'Langwasser Süd', departure: departure(-2) }] };
  const lines = html(lineLists({ lines: [u1] }, drawing('minutes')));
  assert.ok(lines.includes('<div class="row departure times-minutes by-line resting"><span class="name" title="Langwasser Süd">Langwasser Süd</span></div>') && !lines.includes('class="later"'), lines);
});

test('where the connection is lost, the departures held for that move up as others leave, as many as the answer listed (#364)', () => {
  // an answer of three at 10:00, and those after them in the next two hours, of an answer a few minutes older: with two
  // of the three among them, and one in the minute of the last (10:04, as the answer's third leaves a minute late)
  const board = { name: 'Plärrer', departures: [departure(1), departure(2), departure(3, { delay: 60 })], later: [departure(2), departure(3), departure(4), departure(5), departure(6)] };
  const trips = (out) => [...out.matchAll(/data-trip="T([-\d.e]+)_/g)].map((match) => Number(match[1]));
  const whenBack = `<p class="panel-empty when-back">${en['departures.whenBack']}</p>`;
  const lost = (minutes) => html(departureLists(board, { ...drawing('minutes', NOW + minutes * 60), lost: true }));
  // with the connection, the answer's own, as before
  assert.deepEqual(trips(html(departureLists(board, drawing('minutes')))), [1, 2, 3]);
  // without it, as many as the answer listed, each once; and no line that more come while the page holds more
  assert.deepEqual(trips(lost(0)), [1, 2, 3]);
  assert.ok(!lost(0).includes('when-back'));
  assert.deepEqual(trips(lost(3)), [3, 4, 5]);
  assert.ok(!lost(3).includes('when-back'));
  // at the end of what it holds, the line, after the last; once all have left, alone
  assert.deepEqual(trips(lost(5)), [5, 6]);
  assert.ok(lost(5).endsWith(`</ul>${whenBack}`));
  assert.equal(lost(7), whenBack);
  // of all lines, where the connection is lost, a way's next of those held after the one that has left; with it, it rests
  const u1 = { name: 'U1', mode: 'subway', agency: 'VAG', at: [49.45, 11.07], path: 'line/vag/subway/u1', ways: [{ to: 'Langwasser Süd', departure: departure(-2), later: [departure(-1), departure(4), departure(9)] }] };
  const lines = (lost) => html(lineLists({ lines: [u1] }, { ...drawing('minutes'), lost }));
  assert.deepEqual(trips(lines(true)), [4]);
  assert.ok(lines(false).includes('resting') && trips(lines(false)).length === 0);
});

test('what the page holds for while the connection is lost loses no departure, shows each once, and greys as old as it is (#364)', () => {
  const trips = (list) => list.map((dep) => Number(dep.trip.slice(1, dep.trip.indexOf('_'))));
  // the answer's two, and of an answer a few minutes older those after them: 2 left on time then and is 4 minutes late
  // now, after the answer's two; 4 leaves in the minute of the answer's last, which a delay in seconds puts there
  const board = { departures: [departure(1), departure(3, { delay: 20 })], later: [departure(2), departure(4), departure(5, { cancelled: true }), departure(3)] };
  const held = heldDepartures(board, NOW, true);
  assert.deepEqual(trips(held.departures), [1, 2, 3, 4, 5]);
  assert.deepEqual(trips([...held.reserve]), [2, 4, 5]);
  // (the answer's own, with its newer delay, rather than the older one held; a cancelled one as the answer has them)
  assert.equal(held.departures.find((dep) => dep.trip.startsWith('T3_')).delay, 20);
  assert.ok(held.departures.find((dep) => dep.trip.startsWith('T5_')).cancelled);
  // as many as the answer listed, and whether more are held; with the connection, the answer's alone
  assert.deepEqual([trips(heldDepartures(board, NOW, true, 2).departures), heldDepartures(board, NOW, true, 2).more], [[1, 2], true]);
  assert.deepEqual(trips(heldDepartures(board, NOW, false).departures), [1, 3]);
  // their delays grey once their answer is as old as the list's would be (staleS), not the answer's own
  const rows = (laterNow) => html(departureLists({ name: 'Plärrer', ...board, laterNow }, { ...drawing('minutes'), lost: true, staleS: 120 }));
  assert.equal((rows(NOW - 200).match(/<li class="stale">/g) ?? []).length, 1);
  assert.equal((rows(NOW - 60).match(/<li class="stale">/g) ?? []).length, 0);
  // of all lines: a way's own next until it has left, then the next held after it, not the same trip again of an older
  // answer, where it would stay as if it had not left
  const way = { departure: departure(5), later: [departure(5, { delay: 120 }), departure(10)] };
  const at = (minutes) => trips([nextOfWay(way, NOW + minutes * 60, true)]);
  assert.deepEqual([at(4), at(6), at(6.5)], [[5], [10], [10]]);
  // (one planned before it that leaves after it, five minutes late, is its next after it)
  const overtaken = { departure: departure(5), later: [departure(3, { delay: 300 }), departure(10)] };
  assert.deepEqual(trips([nextOfWay(overtaken, NOW + 6 * 60, true)]), [3]);
  assert.deepEqual(trips([nextOfWay(way, NOW + 360, false)]), [5]);
  // every departure the details may show, by which the page knows that one has left: those held only where it is lost
  const withLines = { ...board, lines: [{ ways: [way, { departure: null }] }] };
  assert.deepEqual(trips(departuresShown(withLines, false)), [1, 3, 5]);
  assert.deepEqual(trips(departuresShown(withLines, true)), [1, 3, 2, 4, 5, 3, 5, 5, 10]);
});

test('a stop whose name does not say its town has the town below its name, in the main heading (#254)', () => {
  assert.equal(toHtml(panelHead(stopHeading('Bruck/ER Rotes Kreuz', 'Erlangen'))), '<div class="panel-head"><h1><span class="stop">Bruck/ER Rotes Kreuz</span><span class="town">Erlangen</span></h1></div>');
  // a name that says its town, and one whose town is not known: the name alone
  assert.equal(toHtml(panelHead(stopHeading('Erlangen Neuer Markt / Rathaus', 'Erlangen'))), '<div class="panel-head"><h1>Erlangen Neuer Markt / Rathaus</h1></div>');
  assert.equal(toHtml(panelHead(stopHeading('Basel SBB', null))), '<div class="panel-head"><h1>Basel SBB</h1></div>');
});

test('the head of the details has the name as the main heading, the switch between the departures and the lines, the chip of the lines to show, and the one of the board', () => {
  const context = drawing();
  assert.equal(toHtml(panelHead('Plärrer', h('p', { class: 'sub' }, 'Departures'))), '<div class="panel-head"><h1>Plärrer</h1><p class="sub">Departures</p></div>');
  // every line: "Filter", as "All lines" is the list beside it (#255)
  const all = choiceChip([], context);
  assert.match(toHtml(all), /^<span class="choice"><button type="button" class="choice-open" aria-label="Filter" aria-haspopup="dialog" title="Which departures\?"><svg class="icon" [^>]*><path d="[^"]+"><\/path><\/svg><span>Filter<\/span><\/button><\/span>$/);
  // the switch, with the chip beside the departures and none beside all lines
  const views = (view) => `<span class="view-switch" role="group" aria-label="View"><button type="button" aria-pressed="${view === 'departures'}" data-view="departures">Next departures</button><button type="button" aria-pressed="${view === 'lines'}" data-view="lines">All lines</button></span>`;
  assert.equal(toHtml(departuresSub('departures', all, context)), `<p class="sub with-choice">${views('departures')}${toHtml(all)}</p>`);
  assert.equal(toHtml(departuresSub('lines', all, context)), `<p class="sub with-choice">${views('lines')}</p>`);
  // (what makes the details the board is not among them: it is in their corner, app.js)
  assert.ok(!toHtml(departuresSub('departures', all, context)).includes('board'));
  // a board has no switch, and a screen on a wall not even the chip
  assert.equal(toHtml(departuresSub(null, all, context)), `<p class="sub with-choice"><span>Departures</span>${toHtml(all)}</p>`);
  assert.equal(toHtml(departuresSub(null, null, context)), '<p class="sub">Departures</p>');
  // one direction: the badge of its line as the departures have it, its name, and the cross that shows all again
  const one = toHtml(choiceChip([{ line: 'U1', mode: 'subway', heading: 61, name: 'Langwasser Süd' }], context));
  assert.match(one, /^<span class="choice chosen"><button [^>]*aria-label="Only U1 Langwasser Süd"/);
  assert.ok(one.includes('<span class="only">Only</span><span class="badge" data-mode="subway">U1</span><span>Langwasser Süd</span></button><button type="button" class="choice-clear" aria-label="Show all directions"'));
  // (with its kind where its stop has the name in two, as the departures say it)
  const tram = toHtml(choiceChip([{ line: '4', mode: 'tram', heading: null, name: 'Gibitzenhof', both: true }], context));
  assert.ok(tram.includes('<span class="badge" data-mode="tram"><span aria-hidden="true">Tram 4</span><span class="spoken">tram 4</span></span>'), tram);
  // several: how many; the departures below name them, and a screen reader hears each
  const five = toHtml(choiceChip(['1', '2', '3', '4', '5'].map((line) => ({ line, mode: 'bus', heading: null, name: 'X' })), context));
  assert.equal(five.match(/class="badge"/g), null);
  assert.ok(five.includes('<span>Only 5 directions</span>'));
  assert.match(five, /aria-label="Only bus 1 X, bus 2 X, bus 3 X, bus 4 X, bus 5 X"/);
});

test('all lines of a stop: the badge of each leading to it, beside its ways with their next departures, under their kinds (#255)', () => {
  const u1 = { name: 'U1', mode: 'subway', agency: 'VAG', at: [49.45, 11.07], path: 'line/vag/subway/u1', ways: [
    { to: 'Langwasser Süd', departure: departure(4, { delay: 120, to: 'Messe' }) },
    { to: 'Fürth Hardhöhe', departure: null },
  ] };
  const tram = { name: '4', mode: 'tram', agency: 'VAG', at: [49.44, 11.06], path: 'line/vag/tram/4', ways: [{ to: 'Gibitzenhof', departure: departure(20 * 60, { line: 'x', mode: 'bus', to: 'Gibitzenhof', platform: '3' }) }] };
  const out = html(lineLists({ lines: [u1, tram] }, drawing('both')));
  // the badge is a link to the line's page, which the page opens itself by what data-line says
  assert.ok(out.startsWith(`<h2 class="rows-head">${en['mode.subway']}</h2><ul class="line-rows"><li><a class="to-line" href="line/vag/subway/u1" aria-label="To line U1" title="To line U1" data-line="{&#34;name&#34;:&#34;U1&#34;,&#34;mode&#34;:&#34;subway&#34;,&#34;agency&#34;:&#34;VAG&#34;,&#34;at&#34;:[49.45,11.07]}"><span class="badge" data-mode="subway">U1<svg class="icon"`));
  // a way: its next departure as a row without the badge, which opens its trip, going where that trip goes
  assert.ok(out.includes(`<ul><li><button type="button" class="row departure times-both by-line" data-trip="T4_20261023"><span class="name" title="Messe">Messe</span><span class="details"><span class="time">10:06</span><span class="delay" data-delay="minor"><span class="planned"><span aria-hidden="true">10:04</span><span class="spoken">planned 10:04 </span></span>+2</span><span class="platform"></span></span><span class="minutes" data-leaves="${NOW + 6 * 60}"`));
  // one with no departure in the next 24 hours: in short where the minutes stand, in full under a mouse; it opens nothing
  assert.ok(out.includes(`<li><div class="row departure times-both by-line resting"><span class="name" title="Fürth Hardhöhe">Fürth Hardhöhe</span><abbr class="later" title="${en['lines.laterLong']}">${en['lines.later']}</abbr></div></li></ul></li></ul>`));
  // of another day: it says so where the minutes stand; and the kind and name are the line's
  assert.ok(out.includes(`<h2 class="rows-head">${en['mode.tram']}</h2><ul class="line-rows"><li><a class="to-line" href="line/vag/tram/4"`));
  assert.ok(out.includes(`<span class="name" title="Gibitzenhof">Gibitzenhof</span><span class="details"><span class="time">06:00</span><span class="delay" data-delay="none"></span><span class="platform">Plat. 3</span></span><span class="day">${en['departures.tomorrow']}</span></button>`));
  // of one kind only, no heading; in minutes, the minutes where the time stands; none at all, as the departures say it
  const minutes = html(lineLists({ lines: [u1] }, drawing('minutes')));
  assert.ok(minutes.startsWith('<ul class="line-rows"><li>'));
  assert.ok(minutes.includes(`<button type="button" class="row departure times-minutes by-line" data-trip="T4_20261023"><span class="name" title="Messe">Messe</span><span class="details"><span class="delay" data-delay="minor">+2</span><span class="platform"></span></span><span class="minutes" data-leaves="${NOW + 6 * 60}" data-far="time">6 min</span>`));
  assert.ok(minutes.includes('<div class="row departure times-minutes by-line resting">'));
  assert.equal(html(lineLists({ lines: [] }, drawing())), `<p class="panel-empty">${en['departures.none']}</p>`);
  // a list with a train that has something wrong with it keeps the place of the sign in every row
  const warned = { ...u1, ways: [{ to: 'Langwasser Süd', departure: departure(4, { warnings: [{ title: null, text: 'Signal failure', severity: 'warning' }] }) }] };
  assert.ok(html(lineLists({ lines: [warned, tram] }, drawing())).includes('<ul class="line-rows signed">'));
});

test('the head of a line: its name and kind, its operator and vehicles, and the switch between its two directions (#256)', () => {
  const line = { name: 'U1', mode: 'subway', agency: 'VAG', vehicles: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], ways: [{ to: 'Langwasser Süd' }, { to: 'Fürth Hardhöhe' }] };
  const head = `<div class="panel-head"><h1><span class="badge" data-mode="subway">U1</span><span>${en['mode.subway']}</span></h1><p class="sub">VAG · 3 vehicles under way</p>`;
  assert.equal(toHtml(lineHead(line, drawing(), 1)), `${head}<p class="sub with-choice line-ways"><span>${en['line.toward']}</span><span class="view-switch ways" role="group" aria-label="${en['line.ways']}">`
    + '<button type="button" aria-pressed="false" data-way="0" title="to Langwasser Süd"><span>Langwasser Süd</span></button><button type="button" aria-pressed="true" data-way="1" title="to Fürth Hardhöhe"><span>Fürth Hardhöhe</span></button></span></p></div>');
  // none to switch: without a way shown, or with one way only, as around a ring; none under way
  assert.equal(toHtml(lineHead(line, drawing())), `${head}</div>`);
  assert.equal(toHtml(lineHead({ ...line, ways: [{ to: 'Ring' }] }, drawing(), 0)), `${head}</div>`);
  assert.ok(toHtml(lineHead({ ...line, vehicles: [] }, drawing())).includes('<p class="sub">VAG · no vehicle under way right now</p>'));
  assert.ok(toHtml(lineHead({ ...line, agency: '', vehicles: [] }, drawing())).includes('<p class="sub">no vehicle under way right now</p>'));
  // (neither where the page does not know it, without a connection)
  for (const vehicles of [line.vehicles, []]) assert.ok(toHtml(lineHead({ ...line, vehicles, counted: false }, drawing())).includes('<p class="sub">VAG</p>'));
});

test('the head of a bus the timetable gives as a tram has an (i) behind its kind, named with that, sent hidden (#358)', () => {
  const line = { name: '65', mode: 'bus', agency: 'VAG', vehicles: [], listed: { modes: ['tram'], partly: false } };
  const info = (said) => `<button type="button" class="kind-info" hidden aria-haspopup="dialog" aria-label="${said}" title="${said}"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true">`;
  const head = toHtml(lineHead(line, drawing()));
  assert.ok(head.startsWith(`<div class="panel-head"><h1><span class="badge" data-mode="bus">65</span><span>${en['mode.bus']}</span>${info(en['kind.listed.tram'])}`), head);
  assert.ok(toHtml(lineHead({ ...line, listed: { modes: ['tram'], partly: true } }, drawing())).includes(info(en['kind.listedPartly.tram'])));
  assert.ok(toHtml(lineHead({ ...line, listed: { modes: ['subway'], partly: false } }, drawing())).includes(info(en['kind.listed.subway'])));
  assert.ok(toHtml(lineHead({ ...line, listed: { modes: ['subway', 'tram'], partly: true } }, drawing())).includes(info(en['kind.listedPartly.both'])));
  assert.ok(!toHtml(lineHead({ ...line, listed: undefined }, drawing())).includes('kind-info'));
  // (a long-distance bus, which the timetable gives as a bus like any other, needs no word on it)
  const coach = toHtml(lineHead({ ...line, name: 'X10', mode: 'coach', listed: { modes: ['bus'], partly: false } }, drawing()));
  assert.match(coach, /data-mode="coach"/);
  assert.ok(!coach.includes('kind-info'), coach);
});

test('the stops of a line in one direction, with its vehicles along them as the map draws them (#256)', () => {
  const stop = (name, more = {}) => ({ id: name.slice(0, 2), name, town: null, path: `stop/${name.toLowerCase()}`, start: false, end: false, ...more });
  const vehicle = (id, more) => ({ id, to: 'Langwasser Süd', delay: null, warnings: [], branch: null, ...more });
  const line = { name: 'U1', mode: 'subway', agency: 'VAG', vehicles: [], ways: [{
    to: 'Langwasser Süd',
    stops: [stop('Hardhöhe'), stop('Gostenhof', { start: true }), stop('Messe', { end: true, start: true }), stop('Langwasser Süd')],
    branches: [{ after: 1, before: null, stops: [stop('Depot')] }],
    vehicles: [
      vehicle('a', { delay: 180, from: 0, until: 1, come: 0.5, track: [NOW - 60, 0, NOW + 60, 1, NOW + 90, 1] }),
      vehicle('b', { to: 'Messe', from: 2, until: 2, come: 0 }),
      vehicle('c', { to: 'Depot', delay: 20, branch: 0, from: -1, until: 0, come: 1 }),
    ],
  }] };
  const out = html(lineStops(line, { ...drawing(), live: true }));
  // a station: a link to its page, which the page opens in the details by its id; the first and the last end the line;
  // on the line its mark as the map draws it, here of its line's own kind alone, where nothing else is known of it
  const sign = '<svg class="stop-sign" viewBox="-6.50 -6.50 13.00 13.00" width="13.00" height="13.00" aria-hidden="true"><rect class="ground" x="-5.50" y="-5.50" width="11" height="11" rx="5.5"></rect><g><rect class="edge" x="-5.50" y="-5.50" width="11" height="11" rx="5.5"></rect><circle data-mode="subway" cx="0.00" cy="0.00" r="2.5"></circle></g></svg>';
  assert.ok(out.startsWith(`<div class="line-body"><ul class="line-stops" data-mode="subway"><li class="on-line station first"><a class="row on-line" href="stop/hardhöhe" data-station="Ha" title="Hardhöhe"><span class="rail">${sign}</span><span class="name">Hardhöhe</span></a></li>`));
  // where some trips start, end, or both: below the name, in a higher row
  assert.ok(out.includes(`<a class="row on-line in-town" href="stop/gostenhof" data-station="Go" title="Gostenhof"><span class="rail">${sign}</span><span class="name"><span class="stop">Gostenhof</span><span class="town">${en['line.starts']}</span></span></a>`));
  assert.ok(out.includes(`<span class="town">${en['line.turns']}</span>`));
  // a branch where it leaves the line, after its station
  assert.ok(out.includes('</a></li><li class="branch-part leaves"><ul class="branch"><li class="on-line station first last"><a class="row on-line" href="stop/depot"'));
  assert.ok(out.includes('<li class="on-line station last"><a class="row on-line" href="stop/langwasser süd"'));
  // The vehicles between the middles of the rows: from 6 px down, Hardhöhe at 22, Gostenhof at 60 (a higher row),
  // the depot of the branch at 98, Messe at 136, Langwasser Süd at 174; the list 196 px high.
  assert.ok(out.includes('<svg class="line-vehicles" height="196">'));
  const at = (id) => out.match(new RegExp(`<g class="line-vehicle" transform="translate\\(([\\d.]+) ([\\d.]+)\\)" data-trip="${id}"`)).slice(1).map(Number);
  // (a halfway between Hardhöhe and Gostenhof, 3 px up, never half over a mark; b standing at Messe; c arrived at the depot, on the
  // branch 28 px beside the line)
  assert.deepEqual([at('a'), at('b'), at('c')], [[30, 38], [30, 136], [58, 98]]);
  // (one without a track has none for the page: it stays where it is until the next answer)
  assert.ok(!out.includes('data-trip="b" role="button" tabindex="0" aria-label="U1 to Messe" data-mode="subway" data-track'));
  // as a button named by its line, where it goes and its delay, with where it will be when in px for the page to move
  // it by itself (its track: placed by it, at the middle of its way between its first two places); the disc of its kind
  // with the name of its line, its arrowhead down the list, and the flag of its delay in the colour of the map, a
  // question mark where none is known
  assert.ok(out.includes(`data-trip="a" role="button" tabindex="0" aria-label="U1 to Langwasser Süd, next stop Gostenhof, +3" data-mode="subway" data-track="${NOW - 60},30,22,${NOW + 60},30,60,${NOW + 90},30,60"><rect class="hit" x="-18" y="-18" width="36" height="36" rx="18"></rect><path d="M0.00,17.00L-6.21,9.08L6.21,9.08Z"></path><circle r="11"></circle><text y="4.0" font-size="11">U1</text><g class="flag major" transform="translate(6.050000000000001 -16)"><rect width="16.8" height="12" rx="4"></rect><text x="8.4" y="9">+3</text></g><rect class="ring" x="-19" y="-21" width="44.9" height="42" rx="10"></rect></g>`));
  // a line named by a number is called by its kind as well, and each vehicle by the stop it comes to next, to tell them apart
  const tram = html(lineStops({ ...line, name: '10', mode: 'tram', ways: [{ ...line.ways[0], vehicles: [vehicle('d', { next: 'Opernhaus', delay: 120, from: 0, until: 1, come: 0.5 })] }] }, drawing()));
  assert.ok(tram.includes('aria-label="Tram 10 to Langwasser Süd, next stop Opernhaus, +2"'), tram);
  assert.ok(out.includes('aria-label="U1 to Messe"') && out.includes('<g class="flag none"') && out.includes('<text x="6.0" y="9">?</text>'));
  // on time to the minute: no flag; without delays coming in, no question mark
  assert.ok(out.includes('data-trip="c" role="button" tabindex="0" aria-label="U1 to Depot, next stop Depot, ±0" data-mode="subway"><rect class="hit" x="-18" y="-18" width="36" height="36" rx="18"></rect><circle r="11"></circle><text y="4.0" font-size="11">U1</text><rect class="ring" x="-19" y="-21" width="38.0" height="42" rx="10"></rect></g>'));
  assert.ok(!html(lineStops(line, drawing())).includes('<g class="flag none"'));
  // (right to left the line runs at the other edge of the box the vehicles are drawn in, and the flag is on the side of the names)
  const mirrored = html(lineStops({ ...line, ways: [{ ...line.ways[0], vehicles: [vehicle('m', { delay: 120, from: 0, until: 0, come: 0 })] }] }, { ...drawing(), lang: 'ar', live: true }));
  assert.match(mirrored, /<g class="line-vehicle" transform="translate\(70\.0 /);
  assert.match(mirrored, /<g class="flag [a-z]+" transform="translate\(-/);
  // coloured by delay as the map can be, or with the flags switched off: no flags
  const byDelay = html(lineStops(line, { ...drawing(), live: true, colorBy: 'delay' }));
  assert.ok(byDelay.includes('data-mode="subway" data-delay="minor"') && !byDelay.includes('class="flag'));
  assert.ok(!html(lineStops(line, { ...drawing(), live: true, flags: false })).includes('class="flag'));
  // in the page, which moves them and draws them on a canvas as the map does: each a button that cannot be seen, with
  // where it is and its track, its kind, delay and label
  const moving = html(lineStops(line, { ...drawing(), live: true, moving: true }));
  assert.ok(moving.includes(`<div class="line-vehicles"><canvas class="line-canvas" aria-hidden="true"></canvas><button type="button" class="line-vehicle" data-trip="a" aria-label="U1 to Langwasser Süd, next stop Gostenhof, +3" data-mode="subway" data-late="180" data-label="U1" data-at="30.0,38.0" data-track="${NOW - 60},30,22,${NOW + 60},30,60,${NOW + 90},30,60"></button>`));
  assert.ok(moving.includes('<button type="button" class="line-vehicle" data-trip="c" aria-label="U1 to Depot, next stop Depot, ±0" data-mode="subway" data-late="20" data-label="U1" data-at="58.0,98.0"></button>') && !moving.includes('<svg class="line-vehicles"'));
  // opened from a stop: where that one is, for the page to lay its ring over a vehicle there alone (on the line, on a branch)
  const from = (name) => html(lineStops(line, { ...drawing(), moving: true, chosen: (stop) => stop.name === name }));
  assert.ok(from('Gostenhof').includes('<div class="line-vehicles" data-chosen="30,60">') && from('Depot').includes('<div class="line-vehicles" data-chosen="58,98">'));
  // without vehicles under way, no drawing of them; a direction that is not there, nothing
  assert.ok(!html(lineStops({ ...line, ways: [{ ...line.ways[0], vehicles: [] }] }, drawing())).includes('class="line-vehicles"'));
  assert.deepEqual(lineStops(line, drawing(), 1), []);
});

test('a stop on the line of a trip or a line is drawn as the map draws it: a pill with the dots of its kinds, a heart for a favourite', () => {
  // the kinds in the order of the map's dots, the line's own among them also where nothing else is known
  const pill = html(stopSign(['bus', 'subway', 'tram'], 'bus'));
  assert.ok(pill.startsWith('<svg class="stop-sign" viewBox="-13.50 -6.50 27.00 13.00" width="27.00" height="13.00" aria-hidden="true"><rect class="ground" x="-12.50" y="-5.50" width="25" height="11" rx="5.5"></rect><g><rect class="edge" x="-12.50" y="-5.50" width="25" height="11" rx="5.5"></rect>'), pill);
  assert.deepEqual([...pill.matchAll(/data-mode="(\w+)"/g)].map((match) => match[1]), ['subway', 'tram', 'bus']);
  assert.deepEqual([...html(stopSign([], 'tram')).matchAll(/data-mode="(\w+)"/g)].map((match) => match[1]), ['tram']);
  // a favourite: the heart of the icons, with the same dots
  const heart = html(stopSign(['tram', 'bus'], 'bus', true));
  assert.ok(heart.startsWith('<svg class="stop-sign loved"') && heart.includes('<path class="edge" d="M12,21.35') && (heart.match(/<circle/g) ?? []).length === 2, heart);
  // a row as high as one with a town where more than three kinds call: a pill of two rows, a heart that large
  assert.deepEqual([tallMark(['subway', 'tram', 'bus'], 'bus'), tallMark(['subway', 'tram', 'bus', 'regional'], 'bus'), tallMark([], 'bus')], [false, true, false]);
  // what a screen reader hears besides the name: the kinds but for the line's own, and a favourite
  const context = { ...drawing(), list: (items) => items.join(' and ') };
  assert.equal(stopSaid(['subway', 'tram', 'bus'], 'bus', false, context), `, ${en['mode.subway']} and ${en['mode.tram']}`);
  assert.equal(stopSaid(['bus'], 'bus', true, context), `, ${en['search.favourite']}`);
  assert.equal(stopSaid([], 'bus', false, context), '');
});

test('the stop a list was opened from has the ring of an open stop on the map: the colours of its kinds round its mark, on white edges', () => {
  // round a pill: its outline grown, the colours in a band, a share each from the top, and white on either side
  const pill = html(stopRing(['subway', 'tram', 'bus'], 'bus', false, 'ring-a'));
  assert.ok(pill.startsWith('<svg class="stop-ring"') && pill.includes('<mask id="ring-a-edge">') && pill.includes('<mask id="ring-a-colours">'), pill);
  assert.ok(pill.includes('<rect class="edges"') && pill.includes('mask="url(#ring-a-edge)"') && pill.includes('<g mask="url(#ring-a-colours)">'));
  assert.deepEqual([...pill.matchAll(/class="share" data-mode="(\w+)"/g)].map((match) => match[1]), ['subway', 'tram', 'bus']);
  // (the first share from the top, as the hands of a clock go: its first point straight up)
  assert.ok(pill.includes('points="0,0 0.00,-60.00 '), pill);
  // round a heart: its outline
  const heart = html(stopRing(['tram', 'bus'], 'bus', true, 'ring-b'));
  assert.ok(heart.includes('<path d="M12,21.35') && (heart.match(/class="share"/g) ?? []).length === 2, heart);
  // in a line card, where the context says which: its row, said so
  const line = { name: '6', mode: 'bus', agency: 'VAG', vehicles: [], ways: [{ to: 'Westfriedhof', stops: [
    { id: 'A', name: 'Aufseßplatz', town: null, path: 'stop/a', modes: ['bus'], start: false, end: false },
    { id: 'P', name: 'Plärrer', town: null, path: 'stop/p', modes: ['subway', 'tram', 'bus'], start: false, end: false },
  ], branches: [], vehicles: [] }] };
  const out = html(lineStops(line, { ...drawing(), list: (items) => items.join(' and '), chosen: (stop) => stop.id === 'P' }));
  assert.equal((out.match(/class="stop-ring"/g) ?? []).length, 1);
  assert.ok(out.includes(`<span class="spoken">, ${en['mode.subway']} and ${en['mode.tram']}, ${en['stop.chosen']}</span>`), out);
});

test('a vehicle on the line of a list is on a stop or halfway between two, never half over a mark; standing at a stop, it has no arrowhead', () => {
  // at a stop from 100 to 120, then to the next stop 40 px down by 220
  const track = [100, 30, 20, 120, 30, 20, 220, 30, 60];
  assert.deepEqual(vehicleSpot(track, 90), { x: 30, y: 20, standing: true });
  assert.deepEqual(vehicleSpot(track, 110), { x: 30, y: 20, standing: true });
  // on its way: on the stop it left for the first quarter, halfway (3 px up, for its arrowhead below) in between, on the next for the last
  assert.deepEqual(vehicleSpot(track, 140), { x: 30, y: 20, standing: false });
  assert.deepEqual(vehicleSpot(track, 170), { x: 30, y: 37, standing: false });
  assert.deepEqual(vehicleSpot(track, 200), { x: 30, y: 60, standing: false });
  // arrived at the last place of its track: standing there
  assert.deepEqual(vehicleSpot(track, 230), { x: 30, y: 60, standing: true });
});

test('a vehicle of the stops of a line goes along its track as the time goes', () => {
  const track = [100, 36, 20, 160, 36, 80, 220, 36, 80, 280, 54, 110];
  assert.deepEqual([50, 100, 130, 160, 200, 250, 280, 400].map((now) => trackAt(track, now)), [[36, 20], [36, 20], [36, 50], [36, 80], [36, 80], [45, 95], [54, 110], [54, 110]]);
});

test('a vehicle carries the first word of its line on its disc, and its delay as a flag where it is not on time', () => {
  assert.deepEqual(['U1', 'ICE 25', 'Bus 123', 'ABCDEF', ' '].map(vehicleLabel), ['U1', 'ICE', 'Bus', 'ABCD', '?']);
  assert.deepEqual([[-90, false], [20, false], [150, false], [400, false], [null, false], [null, true]].map(([delay, live]) => delayFlag(delay, live)),
    [{ text: '−1', color: 'early' }, null, { text: '+3', color: 'major' }, { text: '+7', color: 'severe' }, null, { text: '?', color: 'none' }]);
});

test('a vehicle whose known way has ended is placed by the stops the page holds, and not at the first before it gets there where it comes from elsewhere', () => {
  // (at the first from 100 to 120, at the second from 220 to 230)
  const track = [[100, 120, 49, 11], [220, 230, 50, 12]];
  const at = (time, begins) => { const place = placeByStops(track, time, begins); return place && [place.lat, place.lon]; };
  assert.deepEqual([110, 130, 170, 210, 225].map((time) => at(time, true)), [[49, 11], [49, 11], [49.5, 11.5], [50, 12], [50, 12]]);
  assert.equal(at(231, true), null);
  // (a trip waits at its first stop; a ride one gets on further along is not there yet)
  assert.deepEqual([at(50, true), at(50, false), at(100, false)], [[49, 11], null, [49, 11]]);
  assert.equal(placeByStops([], 50, true), null);
});

test('hours in a language read right to left keep the half of the day, and the digits of a 24-hour clock their order', () => {
  const at = (hour) => Date.UTC(2026, 10, 23, hour) / 1000;
  const clock = (lang) => {
    const hour = new Intl.DateTimeFormat(`${lang}-u-ca-gregory-nu-latn`, { hour: 'numeric', timeZone: 'UTC' });
    const time = new Intl.DateTimeFormat(`${lang}-u-ca-gregory-nu-latn`, { timeStyle: 'short', timeZone: 'UTC' });
    return { lang, hour: (epoch) => hour.format(epoch * 1000), time: (epoch) => time.format(epoch * 1000) };
  };
  const arabic = clock('ar');
  const rest = (epoch) => arabic.hour(epoch).replace(/^\d+/, '');
  assert.notEqual(rest(at(8)), rest(at(20)));
  // (within one half of the day it is said once, each number whole; across the two, with each)
  assert.equal(hoursText(at(8), at(10), arabic), `\u2067\u20688\u2069–\u206810\u2069${rest(at(10))}\u2069`);
  assert.equal(hoursText(at(5), at(20), arabic), `\u2067\u20685${rest(at(5))}\u2069–\u20688${rest(at(20))}\u2069\u2069`);
  assert.equal(hoursText(at(5), at(20), clock('he')), '\u20665:00–20:00\u2069');
});

test('the ways of all connections of a list are each there once, with their walks, and what is still to be asked for (#438)', () => {
  const [start, goal, here] = [{ id: 's', lat: 49, lon: 10 }, { id: 'g', lat: 49, lon: 13 }, { lat: 49, lon: 9.9 }];
  const stop = (station, lon) => ({ station, lat: 49, lon });
  const ride = (trip) => ({ kind: 'ride', trip, from: { call: 0 }, until: { call: 3 } });
  const walk = (more = {}) => ({ kind: 'walk', minutes: 4, ...more });
  const tram = { mode: 'tram', path: [49, 10.1, 49, 11], stops: [stop('a', 10.1), stop('b', 11)] };
  const train = { mode: 'regional', path: [49, 11.2, 49, 12.8], stops: [stop('c', 11.2), stop('d', 12.8)] };
  const known = new Map([
    ['x_20261116.0.3,y_20261116.0.3', { rides: [tram, train], walks: [[49, 10, 49.1, 10.05, 49, 10.1], null, null] }],
    ['x_20261117.0.3,y_20261117.0.3', { rides: [tram, train], walks: [[49, 10, 49.1, 10.05, 49, 10.1], null, null] }],
    ['gone_20261116.0.3', null],
  ]);
  const both = (day) => [walk(), ride(`x_${day}`), walk(), ride(`y_${day}`), walk()].map((leg) => ({ ...leg }));
  const list = [{ legs: both('20261116') }, { legs: both('20261117') }, { legs: [ride('gone_20261116')] }, { legs: [ride('new_20261116')] }];
  const shown = waysShown({ from: start, to: goal }, list, (rides) => known.get(rides));
  assert.deepEqual(shown.ways, [tram, train]);
  assert.deepEqual(shown.missing, ['new_20261116.0.3']);
  // (along its way, or straight to where the next ride leaves from; at the start and at the end from and to the mark of the stop)
  const place = ({ lat, lon }) => ({ lat, lon });
  assert.deepEqual(shown.walks, [
    { points: [{ lat: 49, lon: 10 }, { lat: 49.1, lon: 10.05 }, { lat: 49, lon: 10.1 }], from: start },
    { points: [tram.stops[1], train.stops[0]].map(place) },
    { points: [train.stops[1], goal].map(place), to: goal },
  ]);
  // (its lines, each once with the ways it takes here, in the order of the rows: with their kind where the list has a name in two, as its badges)
  const named = (line, mode, trip, more = {}) => ({ ...ride(trip), line, mode, ...more });
  const lines = (...rides) => waysShown({ from: start, to: goal }, rides.map((legs) => ({ legs })), (asked) => ({ rides: asked.split(',').map((one) => (one.startsWith('x') ? tram : train)), walks: Array(3).fill(null) })).lines.map(({ line, mode, both, ways }) => [line, mode, both, ways.map((way) => (way === tram ? 'tram' : 'train')).join()]);
  // (on a board of which not all rows are in sight: as those say it, whose names are those of all)
  const [tram4, bus4] = [{ legs: [named('4', 'tram', 'x_20261116')] }, { legs: [named('4', 'bus', 'y_20261116')] }];
  const one = () => ({ rides: [tram], walks: [null, null] });
  assert.deepEqual([waysShown({ from: start, to: goal }, [tram4], one).lines[0].both, waysShown({ from: start, to: goal }, [tram4], one, [tram4, bus4]).lines[0].both], [false, true]);
  // (of each line the first connection that takes it there on each of its ways, and of the first connection its ways)
  assert.deepEqual(waysShown({ from: start, to: goal }, [tram4, bus4, tram4], one).lines.map(({ connections }) => connections), [[tram4], [bus4]]);
  const [there, elsewhere, again] = ['x_20261116', 'y_20261116', 'x_20261117'].map((trip) => ({ legs: [named('U3', 'subway', trip)] }));
  const u3 = waysShown({ from: start, to: goal }, [there, elsewhere, again], (asked) => ({ rides: [asked.startsWith('x') ? tram : train], walks: [null, null] })).lines[0];
  assert.deepEqual([u3.ways, u3.connections], [[tram, train], [there, elsewhere]]);
  assert.deepEqual([shown.next, waysShown({ from: start, to: goal }, list.slice(2), (rides) => known.get(rides)).next, waysShown({ from: start, to: goal }, [], one).next], [[tram, train], [], []]);
  // (and where one gets on, changes and gets off with that, with their names, each stop once; but not the two the list is between, nor one a vehicle goes on from as another line)
  const stopping = (trip, from, until, more = {}) => ({ ...ride(trip), mode: 'tram', from: { call: 0, station: from, name: from.toUpperCase() }, until: { call: 3, station: until, name: until.toUpperCase() }, ...more });
  const changes = (legs, more = {}) => waysShown({ from: start, to: goal, ...more }, [{ legs }, { legs: [stopping('x_20261117', 'a', 'b')] }], (asked) => ({ rides: asked.split(',').map((one) => (one.startsWith('x') ? tram : train)), walks: Array(3).fill(null) })).changes;
  assert.deepEqual(changes([walk(), stopping('x_20261116', 'a', 'b'), walk(), stopping('y_20261116', 'c', 'd'), walk()]), [
    { station: 'a', name: 'A', mode: 'tram', lat: 49, lon: 10.1 }, { station: 'b', name: 'B', mode: 'tram', lat: 49, lon: 11 }, { station: 'c', name: 'C', mode: 'regional', lat: 49, lon: 11.2 }, { station: 'd', name: 'D', mode: 'regional', lat: 49, lon: 12.8 },
  ]);
  assert.deepEqual(changes([stopping('x_20261116', 's', 'b'), stopping('y_20261116', 'b', 'g')]).map(({ station }) => station), ['b']);
  assert.deepEqual(changes([stopping('x_20261116', 's', 'b'), stopping('y_20261116', 'b', 'g', { rideOn: true })]), []);
  assert.deepEqual(changes([walk({ own: true }), stopping('x_20261116', 's', 'b'), stopping('y_20261116', 'b', 'g')], { place: here }).map(({ station }) => station), ['s', 'b']);
  assert.deepEqual(waysShown({ from: start, to: goal }, [], one).changes, []);
  assert.deepEqual(lines([named('4', 'tram', 'x_20261116'), named('RE1', 'regional', 'y_20261116')], [named('4', 'tram', 'y_20261117')], [named('4', 'tram', 'x_20261118')]), [['4', 'tram', false, 'tram,train'], ['RE1', 'regional', false, 'train']]);
  assert.deepEqual(lines([named('4', 'tram', 'x_20261116')], [named('4', 'bus', 'y_20261116')], [named('8', 'bus', 'x_20261116', { twoKinds: true })]), [['4', 'tram', true, 'tram'], ['4', 'bus', true, 'train'], ['8', 'bus', true, 'tram']]);
  // (from where the rider is their own walk to the first ride; from home, whose place the page does not know, none, and the walk after it from the stop)
  const own = (more) => waysShown({ from: start, to: goal, ...more }, [{ legs: [walk({ own: true, ...(more.place ? { path: [49, 9.9, 49, 10.1] } : {}) }), ...both('20261116').slice(more.place ? 1 : 0)] }], (rides) => known.get(rides)).walks;
  assert.deepEqual(own({ place: here })[0], { points: [{ lat: 49, lon: 9.9 }, { lat: 49, lon: 10.1 }] });
  assert.deepEqual(own({ home: 6 }), shown.walks);
  assert.deepEqual(waysShown({ from: start, to: goal, place: here }, [{ legs: [walk({ own: true }), ...both('20261116').slice(1)] }], (rides) => known.get(rides)).walks[0], { points: [here, tram.stops[0]].map(place) });
});
