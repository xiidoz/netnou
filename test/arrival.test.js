// The page's rules for the departures of a stop opened from a trip, from its
// arrival there (#428; public/panel.js): where the list starts, how many
// minutes each departure leaves to change, which ones the trip will now miss
// and which of those stay, and the minutes to change as typed in the settings;
// and how the details of the stop list them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { LONGEST_WALK_M } from '../server/lib/walks.js';
import { LANGUAGES, t as translate } from '../public/i18n.js';
import en from '../public/locales/en.js';
import fr from '../public/locales/fr.js';
import { changeRows, departureLists, kmMinutes, leftFrom, lineLeftFrom, lineLists, PACE, paceOf, PACES, reachOf, readChange, startOf, stepChange, stepPace, stopToday, toHtml, WALK, walkOf, WALKS, walkSeconds } from '../public/panel.js';

const T = (hhmm, seconds = 0) => Date.parse(`2026-11-16T${hhmm}:00Z`) / 1000 + seconds;
const dep = (trip, hhmm, delay = 0) => ({ trip, planned: T(hhmm), delay, line: trip, mode: 'tram', to: '', platform: '', cancelled: false, warnings: [] });
const said = (rows) => rows.map(({ dep: { trip }, kind, minutes, by }) => (kind === 'missed' ? `${trip} missed by ${by}` : `${trip} ${kind} ${minutes}`));

test('the list starts at the minute of the expected arrival plus the minutes to change; a change of the minutes starts it afresh', () => {
  assert.equal(startOf({ planned: T('13:44'), delay: 0 }, 1), T('13:45'));
  assert.equal(startOf({ planned: T('13:44'), delay: 130 }, 1), T('13:47'));
  // (a delay not known: the planned time counts)
  assert.equal(startOf({ planned: T('13:44'), delay: null }, 3), T('13:47'));
  assert.equal(startOf({ planned: T('13:44', 40), delay: 0 }, 13), T('13:57'));
  // (the minute it is shown to arrive in: 40 s late shows as 13:45, +1)
  assert.equal(startOf({ planned: T('13:44'), delay: 40 }, 1), T('13:46'));
});

test('each departure the minutes it leaves to change; below the minutes set "short"; in the minute of the arrival or before it missed, by how much', () => {
  // (the U1 due at 13:44 is 2 minutes late: S4 13:45, tram 11 and S3 13:46, U2 13:47)
  const arrival = { planned: T('13:44'), delay: 120 };
  const rows = changeRows([dep('S4', '13:45'), dep('11', '13:44', 120), dep('S3', '13:46'), dep('U2', '13:46', 60), dep('S1', '14:00')], arrival, 3, T('13:37'));
  assert.deepEqual(said(rows), ['S4 missed by 1', '11 missed by 0', 'S3 missed by 0', 'U2 short 1', 'S1 change 14']);
  // (a departure whose delay is not known counts by its planned time)
  assert.deepEqual(said(changeRows([dep('X', '13:50', null)], arrival, 1, T('13:37'))), ['X change 4']);
  // (from the minute the arrival is shown in: 40 s late shows as 13:45, so what leaves at 13:45 leaves as it arrives)
  assert.deepEqual(said(changeRows([dep('S4', '13:45'), dep('S3', '13:46')], { planned: T('13:44'), delay: 40 }, 1, T('13:37'))), ['S4 missed by 0', 'S3 change 1']);
});

test('a departure from a stop close by leaves the minutes that are left after the walk there; below the minutes set "short", with none left missed (#430)', () => {
  const arrival = { planned: T('13:40'), delay: 0 };
  const walked = (minutes) => said(changeRows([{ ...dep('S1', '13:49'), stop: 'Nordtor', walk: { metres: 390, minutes } }], arrival, 3, T('13:37')));
  assert.deepEqual([5, 6, 7, 9, 11, 0].map((minutes) => walked(minutes)[0]), ['S1 change 4', 'S1 change 3', 'S1 short 2', 'S1 missed by 0', 'S1 missed by 2', 'S1 change 9']);
});

test('of more than three missed, the earliest stays, the first one offered, and the two closest; in the order they leave', () => {
  const arrival = { planned: T('13:44'), delay: 600 };
  const missed = ['13:45', '13:46', '13:47', '13:48', '13:49', '13:50', '13:52', '13:53'].map((hhmm, k) => dep(`m${k}`, hhmm));
  const rows = changeRows([...missed, dep('S1', '14:00')], arrival, 1, T('13:37'));
  assert.deepEqual(said(rows), ['m0 missed by 9', 'm6 missed by 2', 'm7 missed by 1', 'S1 change 6']);
  // (three or fewer: all of them)
  assert.deepEqual(said(changeRows(missed.slice(5), arrival, 1, T('13:37'))), ['m5 missed by 4', 'm6 missed by 2', 'm7 missed by 1']);
});

test('of more than three missed, the two closest are those missed by the least, after a walk not always the last to leave (#430)', () => {
  // (arrival at 13:54: three of the stop's own, and two that leave later from a stop 6 minutes away on foot)
  const away = (trip, hhmm) => ({ ...dep(trip, hhmm), stop: 'Nordtor', walk: { metres: 450, minutes: 6 } });
  const rows = changeRows([dep('own-46', '13:46'), dep('own-53', '13:53'), dep('own-54', '13:54'), away('far-57', '13:57'), away('far-58', '13:58'), dep('S1', '14:00')], { planned: T('13:54'), delay: 0 }, 1, T('13:37'));
  assert.deepEqual(said(rows), ['own-46 missed by 8', 'own-53 missed by 1', 'own-54 missed by 0', 'S1 change 6']);
});

test('a departure that has left goes, as departed rows do; the one after it is then the earliest missed', () => {
  const arrival = { planned: T('13:44'), delay: 600 };
  const missed = ['13:45', '13:46', '13:47', '13:48', '13:49'].map((hhmm, k) => dep(`m${k}`, hhmm));
  assert.deepEqual(said(changeRows(missed, arrival, 1, T('13:46', 31))), ['m2 missed by 7', 'm3 missed by 6', 'm4 missed by 5']);
  assert.deepEqual(said(changeRows(missed, arrival, 1, T('13:45', 31))), ['m1 missed by 8', 'm3 missed by 6', 'm4 missed by 5']);
});

test('the minutes to change as typed: digits of any script, rounded, from 1 to 60; nothing for what is no number', () => {
  assert.equal(readChange('13'), 13);
  assert.equal(readChange(' 13 '), 13);
  assert.equal(readChange('١٣'), 13);
  assert.equal(readChange('۱۵'), 15);
  assert.equal(readChange('１３'), 13);
  assert.equal(readChange('१३'), 13);
  assert.equal(readChange('13.6'), 14);
  assert.equal(readChange('13,4'), 13);
  assert.equal(readChange('0'), 1);
  assert.equal(readChange('75'), 60);
  assert.equal(readChange(''), null);
  assert.equal(readChange('x'), null);
  assert.equal(readChange('-'), null);
});

test('the keys of the minutes to change: up and down by 1, page up and page down by 5, home and end to 1 and 60; other keys are not theirs', () => {
  assert.equal(stepChange(13, 'ArrowUp'), 14);
  assert.equal(stepChange(13, 'ArrowDown'), 12);
  assert.equal(stepChange(13, 'PageUp'), 18);
  assert.equal(stepChange(13, 'PageDown'), 8);
  assert.equal(stepChange(1, 'ArrowDown'), 1);
  assert.equal(stepChange(3, 'PageDown'), 1);
  assert.equal(stepChange(58, 'PageUp'), 60);
  assert.equal(stepChange(60, 'ArrowUp'), 60);
  assert.equal(stepChange(13, 'Enter'), null);
  assert.equal(stepChange(13, 'Home'), 1);
  assert.equal(stepChange(13, 'End'), 60);
});

// ---------- the details of the stop ----------

const html = (nodes) => [nodes].flat().map(toHtml).join('');
// (times of day in UTC, so that the test reads the same anywhere)
const drawing = (more = {}) => ({
  t: (key, params) => translate(key, params, en),
  time: (epoch) => new Date(epoch * 1000).toISOString().slice(11, 16),
  day: (epoch) => new Date(epoch * 1000).toISOString().slice(0, 10),
  now: T('13:30'),
  times: 'minutes',
  ...more,
});
const ARRIVAL = { line: 'U1', mode: 'subway', to: 'Fürth Hardhöhe', planned: T('13:44'), delay: 0, platform: '1', start: T('13:46'), state: 'ahead' };
const stopOf = (departures, arrival = ARRIVAL) => ({ name: 'Hauptbahnhof', departures, arrival });

test('the walking pace: 3 to 7 km/h, 5 unless one of those is kept; up and down a step, home and end to the slowest and the fastest (#430)', () => {
  assert.deepEqual([PACES, PACE], [[3, 4, 5, 6, 7], 5]);
  // (as kept in the browser, or as asked for in an address)
  assert.deepEqual([3, 7, '4', 5.5, 0, 'x', '', null, undefined].map(paceOf), [3, 7, 4, 5, 5, 5, 5, 5, 5]);
  assert.deepEqual(['ArrowUp', 'ArrowDown', 'Home', 'End'].map((key) => stepPace(5, key)), [6, 4, 3, 7]);
  assert.deepEqual([stepPace(7, 'ArrowUp'), stepPace(3, 'ArrowDown')], [7, 3]);
  // (a page is a step too, rather than a scroll of the settings that takes the pace out of sight)
  assert.deepEqual([stepPace(5, 'PageUp'), stepPace(5, 'PageDown')], [6, 4]);
  assert.deepEqual(['a', 'Enter', 'Tab', 'ArrowLeft', 'toString'].map((key) => stepPace(5, key)), [null, null, null, null, null]);
  // (what a step means: how long 1 km takes)
  assert.deepEqual(PACES.map(kmMinutes), [20, 15, 12, 10, 9]);
});

test('the longest walk: 5, 10, 15, 20 or 30 minutes, 10 unless one of those is kept; as far as one gets in them at the pace (#449)', () => {
  assert.deepEqual([WALKS, WALK], [[5, 10, 15, 20, 30], 10]);
  assert.deepEqual([5, 30, '15', 12, 0, 'x', '', null, undefined].map(walkOf), [5, 30, 15, 10, 10, 10, 10, 10, 10]);
  assert.deepEqual(WALKS.map((walk) => reachOf(walk, 5)), [416, 833, 1250, 1666, 2500]);
  // (as far as the walks are kept: no setting reaches beyond them)
  assert.equal(reachOf(30, 7), LONGEST_WALK_M);
  // (exactly the ways whose minutes are no more than those: one metre on is a minute more)
  for (const walk of WALKS) for (const pace of PACES) assert.deepEqual([walkSeconds(reachOf(walk, pace), pace), walkSeconds(reachOf(walk, pace) + 1, pace)], [walk * 60, walk * 60 + 60]);
});

test('a list from an arrival begins with the arrival, in a list of its own, said as one sentence, its minutes to change a button and a cross for the list from now', () => {
  const said = html(departureLists(stopOf([dep('U2', '13:47')]), drawing({ change: 2 })));
  // (its own, as with all lines: its buttons leave the column of the minutes below as narrow as their figures)
  assert.ok(said.startsWith('<ul class="rows departures arrival-list"><li class="arrival"><div class="row departure times-both arrival resting">'), said.slice(0, 200));
  assert.ok(said.includes('</div></li></ul><ul class="rows departures"><li><button type="button" class="row departure times-both" data-trip="U2">'), said);
  assert.ok(said.includes('<span class="badge" data-mode="subway" aria-hidden="true">U1</span><span class="name" aria-hidden="true">Arrival</span>'));
  // (its time with the delay as a sum, and its platform)
  assert.ok(said.includes('<span class="details" aria-hidden="true"><span class="time">13:44</span><span class="delay" data-delay="ok"><span class="planned"></span>±0</span><span class="platform">Plat. 1</span></span>'));
  assert.ok(said.includes('<span class="spoken">U1 arrives here at 13:44. Departures from then.</span>'));
  // (named by what it shows, which speech input says, and described by the sentence: WCAG 2.5.3)
  assert.ok(said.includes('<span class="end"><span id="least-said" hidden>At least 2 minutes to change, change it</span><button type="button" class="least" aria-expanded="false" aria-controls="settings" aria-describedby="least-said" data-focus="least"><span>at least 2 min</span> <small>to change</small></button>'), said);
  assert.ok(said.includes('<button type="button" class="clear" aria-label="Show departures from now" title="Show departures from now" data-focus="clear"><svg class="icon"'));
  // (late: the time it comes, and the planned one in the sum)
  const late = html(departureLists(stopOf([dep('U2', '13:49')], { ...ARRIVAL, delay: 120 }), drawing({ change: 2 })));
  assert.ok(late.includes('<span class="time">13:46</span><span class="delay" data-delay="minor"><span class="planned"><span aria-hidden="true">13:44</span>'));
  assert.ok(late.includes('U1 arrives here at 13:46.'));
});

test('each departure from an arrival says on the right the minutes it leaves to change, "only" below the minutes set, and the time it leaves below its destination', () => {
  const said = html(departureLists(stopOf([dep('U2', '13:45'), dep('S1', '13:58')]), drawing({ change: 2 })));
  assert.ok(said.includes('<span class="minutes change"><span aria-hidden="true">only 1 min</span><small aria-hidden="true">to change</small><span class="spoken">only 1 minute to change</span></span>'));
  assert.ok(said.includes('<span class="minutes change"><span aria-hidden="true">14 min</span><small aria-hidden="true">to change</small><span class="spoken">14 minutes to change</span></span>'));
  // (the time it leaves always, whatever the visitor chose for the times: the minutes on the right are not until it leaves)
  assert.ok(said.includes('<span class="details"><span class="time">13:58</span>'));
  assert.ok(!said.includes('data-leaves'));
  // (above an hour the figure is left out, as of the minutes until a departure: the time below says it)
  const far = html(departureLists(stopOf([dep('S2', '14:44'), dep('S3', '14:45')]), drawing({ change: 2 })));
  assert.ok(far.includes('<span class="minutes change"><span aria-hidden="true">60 min</span>'), far);
  assert.ok(far.includes('<span class="minutes change"></span>'), far);
  assert.ok(!far.includes('61 min'));
});

test('a departure from an arrival that the trip misses says so on one line, by how much, or that it leaves as the trip arrives', () => {
  const said = html(departureLists(stopOf([dep('S4', '13:43'), dep('11', '13:44', 20), dep('S1', '13:58')]), drawing({ change: 2 })));
  assert.ok(said.includes('<button type="button" class="row departure times-both missed" data-trip="S4">'));
  assert.ok(said.includes('<span class="minutes change"><span aria-hidden="true">missed</span><small aria-hidden="true">by 1 min</small><span class="spoken">missed by 1 minute</span></span>'));
  assert.ok(said.includes('<span class="minutes change"><span aria-hidden="true">missed</span><small aria-hidden="true">on arrival</small><span class="spoken">missed, leaves on arrival</span></span>'));
});

test('in no language a line of the minutes to change is much longer than in English: the column is as wide as its longest line, and all destinations of the list are as much shorter (#434)', async () => {
  const letters = (text, code) => [...new Intl.Segmenter(code, { granularity: 'grapheme' }).segment(text)].length;
  for (const [code] of LANGUAGES) {
    const texts = (await import(new URL(`../public/locales/${code}.js`, import.meta.url))).default;
    // (the minutes themselves larger and bold, what they are beneath in small print; a word can be longer than that, and stays whole)
    for (const [key, most] of [['arrival.short', 13], ['arrival.missed', 13], ['arrival.by', 16], ['arrival.onArrival', 16], ['arrival.change', 16]]) {
      for (const line of texts[key].replace('{count}', '2').split('\n')) {
        assert.ok(letters(line, code) <= most, `${code}: "${line}" of ${key} is longer than ${most} letters: a \\n where it is to break`);
        assert.equal(line, line.trim(), `${code}: ${key} has a space beside its line break`);
      }
    }
  }
});

test('a break in the text of the minutes to change is one in their column, and none in the sentence for a screen reader (#434)', () => {
  const said = html(departureLists(stopOf([dep('U2', '13:45')]), { ...drawing({ change: 2 }), t: (key, params) => translate(key, params, fr) }));
  assert.ok(said.includes('<span aria-hidden="true">seulement\n1 min</span>'), said);
  assert.ok(said.includes('<span class="spoken">seulement 1 minute pour changer</span>'), said);
  assert.match(fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8'), /\.row\.departure \.minutes\.change \{[^}]*text-align: end;[^}]*white-space: pre;/);
});

test('a departure that leaves a stop close by as the rider gets there on foot is missed, and does not say that it leaves on arrival (#430)', () => {
  const walked = (hhmm) => html(departureLists(stopOf([{ ...dep('S1', hhmm), stop: 'Nürnberg Hbf', walk: { metres: 150, minutes: 2 } }]), drawing({ change: 2 })));
  // (arrival at 13:44, at Nürnberg Hbf at 13:46: the trip is long there, and it is the walk that misses it)
  assert.ok(walked('13:46').includes('<span class="minutes change"><span aria-hidden="true">missed</span><span class="spoken">missed</span></span>'), walked('13:46'));
  assert.ok(walked('13:45').includes('<span class="minutes change"><span aria-hidden="true">missed</span><small aria-hidden="true">by 1 min</small><span class="spoken">missed by 1 minute</span></span>'));
});

test('what is opened from a departure of a stop close by keeps that stop, where one gets on, not the one whose list it is in (#435)', () => {
  const open = { id: 'B', name: 'Bahnhof', lat: 49, lon: 11 };
  const own = dep('U2', '13:58');
  const near = { ...dep('S1', '13:58'), stop: 'Nordtor', station: 'N', at: [49.003, 11.001] };
  assert.equal(leftFrom(own, open), open);
  assert.deepEqual(leftFrom(near, open), { id: 'N', name: 'Nordtor', lat: 49.003, lon: 11.001 });
  // (the row is gone from the answer by the time it is tapped, or the answer is of a server that does not say which stop)
  assert.equal(leftFrom(undefined, open), open);
  assert.equal(leftFrom({ ...near, station: undefined }, open), open);
  // (a line: the stop open where it leaves from there one way or another, else the stop close by its next departure leaves)
  const line = (name, ...departures) => ({ name, mode: 'tram', agency: null, at: [49, 11], ways: departures.map((departure) => ({ to: '', departure })) });
  const later = { ...near, planned: near.planned + 600, stop: 'Post', station: 'P', at: [49.004, 11.002] };
  const lines = [line('U2', own, near), line('S1', later, near, null), line('S2', null)];
  assert.equal(lineLeftFrom(lines[0], lines, open), open);
  assert.equal(lineLeftFrom({ name: 'S1', mode: 'tram', agency: null, at: [49, 11] }, lines, open).id, 'N');
  assert.equal(lineLeftFrom(lines[2], lines, open), open);
  assert.equal(lineLeftFrom({ name: 'S1', mode: 'tram', agency: 'another', at: [49, 11] }, lines, open), open);
  assert.equal(lineLeftFrom(lines[1], undefined, open), open);
  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /select\('trip', row\.dataset\.trip, \{ fit: 'unseen', from: sheetName\(\), fromStop: leftFrom\(tripHint\(row\.dataset\.trip\)\?\.dep, stopOpen\(\)\), /);
  assert.match(app, /selectLine\(line, \{ from: sheetName\(\), fromStop: lineLeftFrom\(line, state\.selection\?\.data\?\.lines, stopOpen\(\)\) \}\);/);
});

test('a departure from a stop close by says from where and how long the walk there is, on a line of its own under its destination', () => {
  const from = (walk) => ({ ...dep('S1', '13:58'), stop: 'Nürnberg Hbf', ...walk });
  const listed = (walk) => html(departureLists(stopOf([from(walk)]), drawing({ change: 2 })));
  const said = listed({ walk: { metres: 150, minutes: 2 } });
  assert.ok(said.includes('<button type="button" class="row departure times-both merged" data-trip="S1">'), said);
  // (said in words, #430)
  const line = '<span class="stop"><span aria-hidden="true">from Nürnberg Hbf\u00a0· <span class="walk">2 min walk</span></span><span class="spoken">from Nürnberg Hbf, 2 minutes&#39; walk</span></span>';
  assert.ok(said.includes(`<span class="name" title=""></span>${line}<span class="details">`), said);
  // (14 minutes from the arrival at 13:44, 2 of them on foot)
  assert.ok(said.includes('<span class="minutes change"><span aria-hidden="true">12 min</span><small aria-hidden="true">to change</small>'), said);
  assert.ok(listed({ walk: { metres: 50, minutes: 1 } }).includes('<span class="spoken">from Nürnberg Hbf, 1 minute&#39;s walk</span>'));
  // (two stations on one spot, as of two operators: no walk to speak of; and an answer kept from before #430)
  for (const none of [{ walk: { metres: 10, minutes: 0 } }, {}]) assert.ok(listed(none).includes('</span><span class="stop">from Nürnberg Hbf</span><span class="details">'));
  // (as in the list from now, where the stops close by stay after the cross)
  const now = html(departureLists({ name: 'Hauptbahnhof', departures: [from({ walk: { metres: 150, minutes: 2 } })] }, drawing()));
  assert.ok(now.includes(line));
});

test('a list from an arrival without departures says so after the arrival; once the trip has arrived it is the list from now, and a stop skipped or a trip cancelled say so in its first row', () => {
  const none = html(departureLists(stopOf([]), drawing({ change: 2 })));
  assert.ok(none.includes('<li class="arrival">'));
  assert.ok(none.endsWith('<p class="panel-empty">No departures in the 24 hours after arriving.</p>'), none);
  const arrived = html(departureLists(stopOf([dep('U2', '13:47')], { ...ARRIVAL, state: 'arrived', start: null }), drawing({ change: 2, now: T('13:45') })));
  assert.ok(!arrived.includes('arrival'));
  assert.ok(arrived.includes('data-leaves'));
  const skipped = html(departureLists(stopOf([dep('U2', '13:47')], { ...ARRIVAL, state: 'skipped', start: null }), drawing({ change: 2 })));
  assert.ok(skipped.includes('<li class="arrival"><div class="row departure times-both arrival resting cancelled">'), skipped.slice(0, 300));
  assert.ok(skipped.includes('<span class="platform">skipped</span>'));
  assert.ok(!skipped.includes('class="end"'));
  const cancelled = html(departureLists(stopOf([dep('U2', '13:47')], { ...ARRIVAL, state: 'cancelled', start: null }), drawing({ change: 2 })));
  assert.ok(cancelled.includes('<span class="platform">Trip cancelled</span>'));
  // (and as the server writes the page of the stop, which has no arrival: as ever)
  assert.equal(html(departureLists(stopOf([dep('U2', '13:47')]), drawing())), html(departureLists({ name: 'Hauptbahnhof', departures: [dep('U2', '13:47')] }, drawing())));
});

test('all lines from an arrival: the arrival first, then each way with the minutes its next departure leaves to change', () => {
  const board = { ...stopOf([]), lines: [{ name: 'U2', mode: 'subway', agency: 'VAG', path: 'line/u2', ways: [{ to: 'Flughafen', departure: dep('U2', '13:50') }] }] };
  const said = html(lineLists(board, drawing({ change: 2 })));
  assert.ok(said.startsWith('<ul class="rows departures arrival-list"><li class="arrival">'), said.slice(0, 120));
  assert.ok(said.includes('<span class="minutes change"><span aria-hidden="true">6 min</span><small aria-hidden="true">to change</small><span class="spoken">6 minutes to change</span></span>'));
  // (a way whose next departure is tomorrow, beyond the hour, says so where the minutes stand, as from now)
  const tomorrow = { ...board, lines: [{ ...board.lines[0], ways: [{ to: 'Flughafen', departure: { ...dep('U2', '13:50'), planned: T('13:50', 13 * 3600 + 25 * 60) } }] }] };
  const later = html(lineLists(tomorrow, drawing({ change: 2 })));
  assert.ok(later.includes('<span class="day">tomorrow</span>'), later);
  assert.ok(!later.includes('<span class="minutes change"></span>'), later);
});

test('the line below the name of a stop with the stops close by says that its lines run here and nearby', () => {
  const today = { date: '2026-11-16', first: T('05:00'), last: T('23:00'), lines: 3, nearby: true };
  assert.equal(html(stopToday(today, drawing())), '<p class="facts">3 lines run here and nearby today, from 05:00 to 23:00</p>');
});
