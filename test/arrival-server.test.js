// Departures from a trip's arrival (#428), what the timetable knows for it:
// when a trip gets to one of its stops (Timetable.arrivalAt), and the stops
// close enough to change to on foot (Timetable.nearbyStations), by the walks of
// a timetable without footpaths: 30 % longer than the straight line between the
// nearest platforms.
//
//   A —— B —— C —— B   the loop trip, at B twice (13:44 and 13:56); tram 4 from B at 13:46 and 13:50:30
//   A —— B —— C        the night trip, at B at 24:40 of the Monday; tram 4 from B at 24:45, and 0:50 of the Tuesday
//   N, 300 m north of B; Z, 342 m away, where a trip only ends;  F, a station 456 m
//   north of B by the platform buses leave from, and 434 m by the one where they only end;  P, a station whose nearest
//   platform is 362 m east of B, though the station's own point is 435 m away;  W, 379 m west of B (bus 9 from there at
//   16:30)
//   at 18:00 from N: tram 4 on to B and C, bus 9 that ends at B, bus 9 to C alone;  at 18:20 bus 9 from P on to N
//   and C, and bus 9 from P that ends at N;  at 19:00 bus 9 from P out to Q, 3.3 km away, and back to P, and to Q
//   and on to N, and to Q and on to B;  at 19:20 bus 7 from P out to Q, back to B and on to N, and from P out to Q,
//   back to N and on to B
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Area } from '../server/lib/area.js';
import { readDataset, writeDataset } from '../server/lib/dataset.js';
import { buildDataset } from '../server/lib/importer.js';
import { walksTo } from '../server/lib/journeys.js';
import { Gathering, Snapshot } from '../server/lib/snapshot.js';
import { serviceDayStart, setTimeZone } from '../server/lib/time.js';
import { Timetable } from '../server/lib/timetable.js';
import { buildWalks } from '../server/lib/walks.js';
import { makeZip } from './helpers.js';

const AREA = Area.fromBbox([49.3, 10.8, 49.7, 11.3]);
const MONDAY = '20261116';
let dir;
let timetable;

const FEED = {
  'agency.txt': 'agency_id,agency_name,agency_url,agency_timezone\n1,Teststadtwerke,https://example.org,Europe/Berlin\n',
  'stops.txt': [
    'stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station,platform_code',
    'A,Anger,49.40,11.00,0,,',
    'B,Bahnhof,49.42,11.00,0,,1',
    'C,Campus,49.44,11.00,0,,',
    'N,Nordtor,49.4227,11.00,0,,',
    'F,Fernweg,49.4241,11.00,1,,',
    'F1,Fernweg,49.4241,11.00,0,F,1',
    'F2,Fernweg,49.4239,11.00,0,F,2',
    'P,Post,49.42,11.006,1,,',
    'P1,Post,49.42,11.005,0,P,1',
    'P2,Post,49.42,11.007,0,P,2',
    'Z,Zielhof,49.423,11.001,0,,',
    'W,Westend,49.42,10.994768,0,,',
    'Q,Quellweg,49.45,11.00,0,,',
  ].join('\n'),
  'routes.txt': 'route_id,agency_id,route_short_name,route_type\nU1,1,U1,1\nB9,1,9,3\nB7,1,7,3\nT4,1,4,0\n',
  'trips.txt': 'route_id,service_id,trip_id,trip_headsign\nT4,WD,via-n,Campus\nB9,WD,to-b,Bahnhof\nB9,WD,n-only,Campus\nB9,WD,p-n,Campus\nB9,WD,p-n-end,Nordtor\nB9,WD,ring-p,Ring\nB9,WD,ring-n,Ring\nB9,WD,p-q-b,Ring\nB7,WD,q-b-n,Ring\nB7,WD,q-n-b,Ring\nU1,WD,loop,Bahnhof\nB9,WD,from-n,Campus\nB9,WD,from-f,Campus\nB7,WD,ends-f,Fernweg\nB9,WD,from-p,Campus\nB9,WD,to-z,Zielhof\nB9,WD,from-w,Campus\nT4,WD,b-1,Campus\nT4,WD,b-2,Campus\nU1,WD,night,Campus\nT4,WD,late,Campus\nT4,WD,early,Campus\n',
  'calendar.txt': `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nWD,1,1,1,1,1,0,0,${MONDAY},20261204\n`,
  'stop_times.txt': [
    'trip_id,arrival_time,departure_time,stop_id,stop_sequence',
    'loop,13:30:00,13:30:00,A,0', 'loop,13:44:00,13:45:00,B,1', 'loop,13:50:00,13:50:00,C,2', 'loop,13:56:00,13:56:00,B,3',
    'from-n,13:50:00,13:50:00,N,0', 'from-n,14:00:00,14:00:00,C,1',
    'from-f,13:52:00,13:52:00,F1,0', 'from-f,14:02:00,14:02:00,C,1',
    'ends-f,17:00:00,17:00:00,C,0', 'ends-f,17:10:00,17:10:00,F2,1',
    'from-p,13:54:00,13:54:00,P1,0', 'from-p,14:04:00,14:04:00,C,1',
    'to-z,13:58:00,13:58:00,P1,0', 'to-z,14:03:00,14:03:00,Z,1',
    'from-w,16:30:00,16:30:00,W,0', 'from-w,16:40:00,16:40:00,C,1',
    'via-n,18:00:00,18:00:00,N,0', 'via-n,18:02:00,18:02:00,B,1', 'via-n,18:10:00,18:10:00,C,2',
    'to-b,18:01:00,18:01:00,N,0', 'to-b,18:05:00,18:05:00,B,1',
    'n-only,18:03:00,18:03:00,N,0', 'n-only,18:12:00,18:12:00,C,1',
    'p-n,18:20:00,18:20:00,P1,0', 'p-n,18:22:00,18:22:00,N,1', 'p-n,18:30:00,18:30:00,C,2',
    'p-n-end,18:21:00,18:21:00,P1,0', 'p-n-end,18:24:00,18:24:00,N,1',
    'ring-p,19:00:00,19:00:00,P1,0', 'ring-p,19:05:00,19:05:00,Q,1', 'ring-p,19:10:00,19:10:00,P1,2',
    'ring-n,19:01:00,19:01:00,P1,0', 'ring-n,19:06:00,19:06:00,Q,1', 'ring-n,19:11:00,19:11:00,N,2',
    'p-q-b,19:02:00,19:02:00,P1,0', 'p-q-b,19:07:00,19:07:00,Q,1', 'p-q-b,19:12:00,19:12:00,B,2',
    'q-b-n,19:20:00,19:20:00,P1,0', 'q-b-n,19:25:00,19:25:00,Q,1', 'q-b-n,19:30:00,19:30:00,B,2', 'q-b-n,19:33:00,19:33:00,N,3',
    'q-n-b,19:21:00,19:21:00,P1,0', 'q-n-b,19:26:00,19:26:00,Q,1', 'q-n-b,19:31:00,19:31:00,N,2', 'q-n-b,19:34:00,19:34:00,B,3',
    'b-1,13:46:00,13:46:00,B,0', 'b-1,13:56:00,13:56:00,C,1',
    'b-2,13:50:30,13:50:30,B,0', 'b-2,14:00:00,14:00:00,C,1',
    'night,24:20:00,24:20:00,A,0', 'night,24:40:00,24:41:00,B,1', 'night,24:50:00,24:50:00,C,2',
    'late,24:45:00,24:45:00,B,0', 'late,24:55:00,24:55:00,C,1',
    'early,00:50:00,00:50:00,B,0', 'early,01:00:00,01:00:00,C,1',
  ].join('\n'),
};

before(async () => {
  setTimeZone('Europe/Berlin');
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'netnou-arrival-'));
  const zipPath = path.join(dir, 'feed.zip');
  fs.writeFileSync(zipPath, makeZip(FEED));
  const file = path.join(dir, 'feed.dataset');
  const data = await buildDataset({ zipPath, area: AREA });
  writeDataset(file, { ...data, walks: buildWalks(data) });
  timetable = new Timetable(readDataset(file));
});

after(() => fs.rmSync(dir, { recursive: true, force: true }));

const at = (hhmm) => serviceDayStart(MONDAY) + +hhmm.slice(0, 2) * 3600 + +hhmm.slice(3) * 60;
const station = (id) => timetable.stopIndex.get(id);

/** A snapshot with the loop trip's delays of the Monday as given. */
function realtimeOf(arrDelay, more = {}) {
  const gathered = new Gathering();
  gathered.put(MONDAY, timetable.tripIndex.get('loop'), {
    arrDelay, depDelay: arrDelay, arrReported: Uint8Array.from(arrDelay, (d) => (d === null ? 0 : 1)), depReported: new Uint8Array(arrDelay.length), skipped: null, cancelled: false, first: 0, last: arrDelay.length - 1, ...more,
  });
  return new Snapshot(gathered.columns({ tripNotes: new Map(), tripSources: new Map(), stationNotes: new Map(), matched: 1 }));
}

test('a trip gets to a stop at its planned arrival there, with the delay reported for it, by which of its calls it is', () => {
  const first = timetable.arrivalAt('loop', MONDAY, 1, null);
  assert.equal(first.planned, at('13:44'));
  assert.equal(first.delay, null);
  assert.equal(first.station, station('B'));
  assert.equal(first.platform, '1');
  assert.deepEqual([first.line, first.mode, first.to, first.skipped, first.cancelled], ['U1', 'subway', 'Bahnhof', false, false]);
  // (a loop: the second time at B is another arrival)
  assert.equal(timetable.arrivalAt('loop', MONDAY, 3, null).planned, at('13:56'));
  const late = timetable.arrivalAt('loop', MONDAY, 1, realtimeOf([null, 120, 120, 60]));
  assert.deepEqual([late.planned, late.delay], [at('13:44'), 120]);
});

test('a trip gets nowhere at its first stop, at a call it does not have, or on a day it does not run', () => {
  assert.equal(timetable.arrivalAt('loop', MONDAY, 0, null), null);
  assert.equal(timetable.arrivalAt('loop', MONDAY, 4, null), null);
  assert.equal(timetable.arrivalAt('loop', MONDAY, -1, null), null);
  assert.equal(timetable.arrivalAt('loop', '20261121', 1, null), null);
  assert.equal(timetable.arrivalAt('nope', MONDAY, 1, null), null);
});

test('an arrival says whether the stop is skipped or the trip cancelled', () => {
  const skipped = timetable.arrivalAt('loop', MONDAY, 1, realtimeOf([null, null, null, null], { skipped: Uint8Array.from([0, 1, 0, 0]) }));
  assert.deepEqual([skipped.skipped, skipped.cancelled], [true, false]);
  const cancelled = timetable.arrivalAt('loop', MONDAY, 1, realtimeOf([null, null, null, null], { cancelled: true }));
  assert.equal(cancelled.cancelled, true);
});

test('the stops close by are those with a way of no more than 520 m there, nearest first, the stop itself not', () => {
  const near = timetable.nearbyStations(station('B'));
  assert.deepEqual(near.map(({ station: s }) => timetable.stops.id.get(s)), ['N', 'P', 'W']);
  assert.ok(Math.abs(near[0].metres - 391) < 5, `N is ${near[0].metres} m away`);
  assert.ok(Math.abs(near[1].metres - 470) < 5, `P is ${near[1].metres} m away by its nearest platform`);
  // (W, 379 m west, where a degree of longitude is short: as far as east would be)
  assert.ok(Math.abs(near[2].metres - 492) < 5, `W is ${near[2].metres} m away`);
  // (and further, when asked: F, by its nearest platform)
  const further = timetable.nearbyStations(station('B'), 600);
  assert.deepEqual(further.map(({ station: s }) => timetable.stops.id.get(s)), ['N', 'P', 'W', 'F']);
  assert.ok(Math.abs(further.at(-1).metres - 564) < 5);
  // (the walk there as a connection has it: the page says one length for it)
  for (const { station: s, metres } of further) assert.equal(metres, timetable.metresBetween(station('B'), s), timetable.stops.id.get(s));
  // (Z, 342 m away, where trips only end, is no stop to change to)
  assert.ok(!timetable.nearbyStations(station('B'), 3000).some(({ station: s }) => timetable.stops.id.get(s) === 'Z'));
  assert.ok(timetable.metresBetween(station('B'), station('Z')) < 520);
  // (and A, 2.2 km away, is none one walks to)
  assert.equal(timetable.metresBetween(station('B'), station('A')), 2894);
  assert.equal(timetable.metresBetween(station('B'), station('Q')), null);
});

const ids = (list) => list.map((dep) => dep.trip.replace(/_\d{8}$/, ''));
const near = () => timetable.nearbyStations(station('B')).map(({ station: s }) => s);
const loop = () => ({ t: timetable.tripIndex.get('loop'), date: MONDAY });
// (the walk from B to each stop close by at a pace: at 5 km/h 5 minutes to N, 6 to P and 6 to W; at 3 km/h 8, 10 and 10)
const walks = (pace = 5) => walksTo(timetable.nearbyStations(station('B')), pace);

test('from an arrival: what leaves the stop and those close by from the start, the trip itself not, each of another stop with its name', () => {
  const board = timetable.departures('B', at('13:30'), null, { from: at('13:45'), near: near(), leaveOut: loop() });
  // (a quiet stop lists at least ten, from further ahead: the first ones are those of the hour)
  assert.deepEqual(ids(board.departures).slice(0, 4), ['b-1', 'from-n', 'b-2', 'from-p']);
  assert.deepEqual(board.departures.slice(0, 4).map((dep) => dep.stop ?? null), [null, 'Nordtor', null, 'Post']);
  // (and which stop that is and where, so that the page can open its trip with it chosen, #435)
  assert.deepEqual(board.departures.slice(0, 4).map((dep) => dep.station ?? null), [null, 'N', null, 'P']);
  const { lat, lon } = timetable.departures('N', at('13:30'), null);
  assert.deepEqual(board.departures[1].at, [lat, lon].map((degrees) => Math.round(degrees * 1e5) / 1e5));
  assert.ok(!('at' in board.departures[0]));
  // (the stop's own name and place stay those of the stop asked for)
  assert.equal(board.name, 'Bahnhof');
  // (once the start has passed, from now: tram 4 at 13:46 has left by 13:47)
  assert.deepEqual(ids(timetable.departures('B', at('13:47'), null, { from: at('13:45'), near: near(), leaveOut: loop() }).departures).slice(0, 3), ['from-n', 'b-2', 'from-p']);
  // (a start ahead is sharp, by the minute a departure is shown to leave in: tram 4 at 13:50:30 leaves in 13:50, before
  // a start at 13:51, though a list from now keeps what has left for half a minute)
  assert.deepEqual(ids(timetable.departures('B', at('13:30'), null, { from: at('13:51'), near: near(), leaveOut: loop() }).departures).slice(0, 2), ['from-p', 'to-z']);
  // (without a start, as today: the loop trip itself leaves at 13:45)
  assert.deepEqual(ids(timetable.departures('B', at('13:30'), null).departures).slice(0, 3), ['loop', 'b-1', 'b-2']);
});

test('the walks to the stops close by: as long as their minutes are counted from, and the minutes at the pace', () => {
  assert.deepEqual([...walks()].map(([s, walk]) => [timetable.stops.id.get(s), walk]), [['N', { metres: 390, minutes: 5 }], ['P', { metres: 470, minutes: 6 }], ['W', { metres: 490, minutes: 6 }]]);
  assert.deepEqual([...walks(3).values()].map(({ minutes }) => minutes), [8, 10, 10]);
});

test('from an arrival, a stop close by lists from the start plus the walk there; each of its rows says the walk', () => {
  const board = (from, pace, now = '13:30') => timetable.departures('B', at(now), null, { from: at(from), near: near(), walks: walks(pace), leaveOut: loop() }).departures;
  // (from 13:45 on: bus 9 leaves N, 5 minutes on foot, at 13:50, just in time, and P, 6 minutes, at 13:54)
  const usual = board('13:45', 5);
  assert.deepEqual(ids(usual).slice(0, 5), ['b-1', 'from-n', 'b-2', 'from-p', 'to-z']);
  assert.deepEqual(usual.slice(0, 4).map((dep) => dep.walk ?? null), [null, { metres: 390, minutes: 5 }, null, { metres: 470, minutes: 6 }]);
  // (a slow walker is at N at 13:53 and at P at 13:55: too late for both)
  const slow = board('13:45', 3);
  assert.deepEqual(ids(slow).slice(0, 3), ['b-1', 'b-2', 'to-z']);
  assert.deepEqual(slow[2].walk, { metres: 470, minutes: 10 });
  // (a minute later there is no time left for the walk to N)
  assert.deepEqual(ids(board('13:46', 5)).slice(0, 3), ['b-1', 'b-2', 'from-p']);
  // (once the start has passed, the walk still counts from it, not from now: at 13:47 the rider who could start at 13:45
  // is at N by 13:50)
  assert.deepEqual(ids(board('13:45', 5, '13:47')).slice(0, 3), ['from-n', 'b-2', 'from-p']);
  // (and what has left there when the rider comes is no more offered than from a start ahead: at P at 13:54:20 the bus of
  // 13:54 is gone, which a list from now would keep for half a minute)
  const gone = timetable.departures('B', at('13:49'), null, { from: at('13:48') + 20, near: near(), walks: walks(), leaveOut: loop() }).departures;
  assert.deepEqual(ids(gone).slice(0, 2), ['b-2', 'to-z']);
  // (the list ends for all stops at once: within 10 minutes of 13:45, not of when the rider is at P at 13:51)
  const short = timetable.departures('B', at('13:30'), null, { from: at('13:45'), near: near(), walks: walks(), leaveOut: loop(), windowS: 600, least: 1 }).departures;
  assert.deepEqual(ids(short), ['b-1', 'from-n', 'b-2', 'from-p']);
});

test('from an arrival that has got later, what a stop close by has between the walk from the start before and from the one afresh stays in the list', () => {
  const listed = (more) => ids(timetable.departures('B', at('13:30'), null, { near: near(), walks: walks(), leaveOut: loop(), limit: 1, least: 1, ...more }).departures);
  // (afresh from 13:47 the walk to N is too long for 13:50; the list from 13:45 has it, and the trip may now miss it)
  assert.deepEqual(listed({ from: at('13:47') }), ['b-2']);
  assert.deepEqual(listed({ from: at('13:45'), counted: at('13:47') }), ['b-1', 'from-n', 'b-2']);
});

test('in a list from now the rows of stops close by say their walk, and none is left out for it', () => {
  const board = timetable.departures('B', at('13:49'), null, { near: near(), walks: walks(), later: true, limit: 1, least: 1 });
  assert.deepEqual(ids(board.departures), ['from-n', 'b-2']);
  assert.deepEqual(board.departures[0].walk, { metres: 390, minutes: 5 });
  // (those after them too, which the page keeps for while its connection is lost)
  assert.deepEqual(board.later.find((dep) => dep.stop === 'Post').walk, { metres: 470, minutes: 6 });
});

test('all lines from an arrival: the next departure each way from a stop close by is one the walk leaves time for', () => {
  const nine = (pace) => timetable.linesAt('B', at('13:30'), null, { from: at('13:45'), near: near(), walks: walks(pace), leaveOut: loop() }).find((line) => line.name === '9').ways.find((way) => way.to === 'Campus').departure;
  assert.equal(nine(5).trip, `from-n_${MONDAY}`);
  assert.deepEqual(nine(5).walk, { metres: 390, minutes: 5 });
  assert.equal(nine(5).station, 'N');
  // (a slow walker misses that and the one from P at 13:54: the next one is from W at 16:30)
  assert.equal(nine(3).trip, `from-w_${MONDAY}`);
  // (and those after the next, which the page keeps for while its connection is lost, say their walk too)
  const way = timetable.linesAt('B', at('13:30'), null, { from: at('13:45'), near: near(), walks: walks(), leaveOut: loop(), laterS: 7200 }).find((line) => line.name === '9').ways.find(({ to }) => to === 'Campus');
  assert.deepEqual(way.later.map((dep) => [dep.trip, dep.walk]), [[`from-p_${MONDAY}`, { metres: 470, minutes: 6 }]]);
});

test('with the stops close by, the limit counts the stop\'s own departures: theirs in that time come on top', () => {
  // (so a list with them reaches as far ahead as the stop's own would: tram 4 at 13:46 and 13:50:30, bus 9 from N at 13:50)
  const listed = (limit, more = {}) => ids(timetable.departures('B', at('13:30'), null, { from: at('13:45'), near: near(), leaveOut: loop(), limit, least: 1, ...more }).departures);
  assert.deepEqual(listed(1), ['b-1']);
  assert.deepEqual(listed(2), ['b-1', 'from-n', 'b-2']);
  // (where the stop has fewer of its own, those close by up to three times the limit)
  assert.deepEqual(listed(3), ['b-1', 'from-n', 'b-2', 'from-p', 'to-z']);
  assert.deepEqual(listed(1, { windowS: 6 * 3600 }), ['b-1']);
  // (without the stops close by, as before)
  assert.deepEqual(ids(timetable.departures('B', at('13:30'), null, { from: at('13:45'), leaveOut: loop(), limit: 1, least: 1 }).departures), ['b-1']);
});

test('a trip that calls at the stop itself is listed from there alone, and not at all where it ends there', () => {
  // (tram 4 from N on to B: once, from B, where it needs no walk; bus 9 from N that ends at B goes nowhere from B; bus 9
  // from N to C alone is from N)
  const board = timetable.departures('B', at('17:55'), null, { from: at('17:55'), near: near(), limit: 10, least: 1 });
  const evening = board.departures.filter((dep) => dep.planned >= at('18:00') && dep.planned <= at('18:05'));
  assert.deepEqual(ids(evening), ['via-n', 'n-only']);
  assert.deepEqual(evening.map((dep) => dep.stop ?? null), [null, 'Nordtor']);
  // (so for all lines and in the filter: no way of bus 9 to B, the stop itself)
  const lines = timetable.linesAt('B', at('17:55'), null, { from: at('17:55'), near: near() });
  const nexts = lines.flatMap((line) => line.ways.map((way) => way.departure)).filter(Boolean).map((dep) => `${dep.trip.replace(/_\d{8}$/, '')} ${dep.stop ?? ''}`);
  assert.ok(!nexts.some((next) => next.startsWith('to-b') || next === 'via-n Nordtor'), nexts.join(', '));
  assert.deepEqual(lines.find((line) => line.name === '9').ways.map((way) => way.to).sort(), ['Campus', 'Ring', 'Zielhof']);
  assert.ok(!timetable.directions('B', { near: near() }).some((direction) => direction.next === 'Bahnhof'));
});

test('a trip that calls at two stops close by is listed from the nearer, and not at all where it goes on only to them', () => {
  // (bus 9 from P on to N and C: from N, 300 m away, not again from P, 362 m; bus 9 from P that ends at N goes nowhere
  // that is not close by already)
  const board = timetable.departures('B', at('18:15'), null, { from: at('18:15'), near: near(), limit: 10, least: 1 });
  const evening = board.departures.filter((dep) => dep.planned >= at('18:20') && dep.planned <= at('18:24'));
  assert.deepEqual(evening.map((dep) => `${dep.trip.replace(/_\d{8}$/, '')} ${dep.stop}`), ['p-n Nordtor']);
  // (so for all lines and in the filter: no way of bus 9 to Nordtor, nor from P on to N)
  const lines = timetable.linesAt('B', at('18:15'), null, { from: at('18:15'), near: near() });
  assert.ok(!lines.find((line) => line.name === '9').ways.some((way) => way.to === 'Nordtor'));
  assert.ok(!timetable.directions('B', { near: near() }).some((direction) => direction.line === '9' && direction.next === 'Nordtor'));
});

test('a trip from a stop close by that goes on beyond the stops close by is listed, though it ends at one of them or the stop itself', () => {
  // (bus 9 from P out to Q and back to P, as a town bus that loops from beside a station; out to Q and on to N, nearer,
  // where it only ends; and out to Q and on to B: each goes somewhere a walk does not)
  const board = timetable.departures('B', at('18:55'), null, { from: at('18:55'), near: near(), limit: 10, least: 1 });
  const evening = board.departures.filter((dep) => dep.planned >= at('19:00') && dep.planned <= at('19:12'));
  assert.deepEqual(evening.map((dep) => `${dep.trip.replace(/_\d{8}$/, '')} ${dep.stop}`), ['ring-p Post', 'ring-n Post', 'p-q-b Post']);
  // (so for all lines and in the filter: bus 9 from P to Q)
  const lines = timetable.linesAt('B', at('18:55'), null, { from: at('18:55'), near: near() });
  assert.ok(lines.find((line) => line.name === '9').ways.some((way) => way.departure?.trip === `ring-p_${MONDAY}`));
  assert.ok(timetable.directions('B', { near: near() }).some((direction) => direction.line === '9' && direction.next === 'Quellweg'));
});

test('a trip that goes beyond the stops close by from one of them is listed from there, though it later leaves a nearer one or the stop itself', () => {
  // (bus 7 from P out to Q, back to B and on to N, where it ends: from P, where it goes somewhere a walk does not, and
  // from B as every departure of the stop itself; from P out to Q, back to N and on to B: from P alone, as from N it
  // goes nowhere a walk does not)
  const board = timetable.departures('B', at('19:15'), null, { from: at('19:15'), near: near(), limit: 10, least: 1 });
  const seven = board.departures.filter((dep) => dep.line === '7');
  assert.deepEqual(seven.map((dep) => `${dep.trip.replace(/_\d{8}$/, '')} ${dep.stop ?? ''}`), ['q-b-n Post', 'q-n-b Post', 'q-b-n ']);
  // (so for all lines and in the filter: bus 7 from P to Q)
  const lines = timetable.linesAt('B', at('19:15'), null, { from: at('19:15'), near: near() });
  assert.ok(lines.find((line) => line.name === '7').ways.some((way) => way.departure?.stop === 'Post'));
  assert.ok(timetable.directions('B', { near: near() }).some((direction) => direction.line === '7' && direction.next === 'Quellweg'));
});

test('from an arrival that has got later: the limit counts from the start the list would have afresh, what leaves before it comes on top', () => {
  // (what the trip may now miss stays in its list, so a busy stop still has a full list of departures it can catch)
  const listed = (counted) => ids(timetable.departures('B', at('13:30'), null, { from: at('13:45'), counted, near: near(), leaveOut: loop(), limit: 1, least: 1 }).departures);
  assert.deepEqual(listed(null), ['b-1']);
  assert.deepEqual(listed(at('13:47')), ['b-1', 'from-n', 'b-2']);
  assert.deepEqual(listed(at('13:51')), ['b-1', 'from-n', 'b-2', 'from-p', 'to-z']);
});

test('from an arrival after midnight: the departures of the same service day and of the next come in the order they leave', () => {
  const night = timetable.arrivalAt('night', MONDAY, 1, null);
  assert.equal(night.planned, at('24:40'));
  const board = timetable.departures('B', at('24:00'), null, { from: at('24:41'), leaveOut: { t: night.t, date: MONDAY } });
  assert.deepEqual(ids(board.departures).slice(0, 2), ['late', 'early']);
});

test('the lines of a stop from an arrival: those close by in, the trip itself no way\'s next departure', () => {
  const lines = timetable.linesAt('B', at('13:30'), null, { from: at('13:45'), near: near(), leaveOut: loop() });
  const way = (name) => lines.find((line) => line.name === name).ways[0];
  assert.equal(way('9').departure.stop, 'Nordtor');
  assert.equal(way('4').departure.trip.replace(/_\d{8}$/, ''), 'b-1');
  // (from a start at 13:51, tram 4 at 13:50:30 is not the next one of its way)
  const later = timetable.linesAt('B', at('13:30'), null, { from: at('13:51'), near: near(), leaveOut: loop() });
  assert.notEqual(later.find((line) => line.name === '4').ways[0].departure?.trip.replace(/_\d{8}$/, ''), 'b-2');
  // (the U1 goes on from B, but its next departure there is the trip itself, or tomorrow's)
  assert.ok(!(way('U1').departure?.trip === `loop_${MONDAY}`));
  // (and what there is to choose from in the filter: the lines close by too)
  assert.ok(timetable.directions('B', { near: near() }).some((direction) => direction.line === '9'));
  assert.ok(!timetable.directions('B').some((direction) => direction.line === '9'));
});

test('what leaves a stop and those close by together: a line and a destination of both keeps what the stop itself says of it', async () => {
  const { facts } = await import('../server/lib/facts.js');
  const own = facts(timetable).stop(station('B'), at('12:00'));
  const together = facts(timetable).stops([station('B'), ...near()], at('12:00'));
  const nordtor = facts(timetable).stop(station('N'), at('12:00'));
  // (tram 4 to Campus leaves B all day, and N at 18:00 alone: its first, last and how often are those of B)
  const shared = [...own.lines].flatMap(([line, ways]) => [...ways.keys()].filter((to) => nordtor.lines.get(line)?.has(to)).map((to) => [line, to]));
  assert.ok(shared.length > 0, 'a line and a destination of both');
  for (const [line, to] of shared) assert.deepEqual(together.lines.get(line).get(to), own.lines.get(line).get(to));
});

test('what leaves a stop and those close by on the service day, together: their lines once each, the first and the last of any', async () => {
  const { facts } = await import('../server/lib/facts.js');
  const own = facts(timetable).stop(station('B'), at('12:00'));
  const together = facts(timetable).stops([station('B'), ...near()], at('12:00'));
  // (B: U1, tram 4 and bus 7; N, P and W: bus 9 and bus 7)
  assert.deepEqual([own.lines.size, together.lines.size], [3, 4]);
  // (the first and the last of any of them, as each says it alone)
  const each = [station('B'), ...near()].map((s) => facts(timetable).stop(s, at('12:00')));
  assert.deepEqual([together.first, together.last], [Math.min(...each.map((known) => known.first)), Math.max(...each.map((known) => known.last))]);
  assert.equal(together.first, at('13:45'));
  // (of how many lines leave them on any day it cannot say)
  assert.equal(together.all, undefined);
  assert.equal(together.date, own.date);
});
