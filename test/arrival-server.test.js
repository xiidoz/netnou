// Departures from a trip's arrival (#428), what the timetable knows for it:
// when a trip gets to one of its stops (Timetable.arrivalAt), and the stops
// whose nearest platforms are close enough to change to on foot
// (Timetable.nearbyStations).
//
//   A —— B —— C —— B   the loop trip, at B twice (13:44 and 13:56)
//   N, 300 m north of B; Z, 342 m away, where a trip only ends;  F, 456 m north of B;  P, a station whose nearest
//   platform is 362 m east of B, though the station's own point is 435 m away
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Area } from '../server/lib/area.js';
import { readDataset, writeDataset } from '../server/lib/dataset.js';
import { buildDataset } from '../server/lib/importer.js';
import { Gathering, Snapshot } from '../server/lib/snapshot.js';
import { serviceDayStart, setTimeZone } from '../server/lib/time.js';
import { Timetable } from '../server/lib/timetable.js';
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
    'F,Fernweg,49.4241,11.00,0,,',
    'P,Post,49.42,11.006,1,,',
    'P1,Post,49.42,11.005,0,P,1',
    'P2,Post,49.42,11.007,0,P,2',
    'Z,Zielhof,49.423,11.001,0,,',
  ].join('\n'),
  'routes.txt': 'route_id,agency_id,route_short_name,route_type\nU1,1,U1,1\nB9,1,9,3\n',
  'trips.txt': 'route_id,service_id,trip_id,trip_headsign\nU1,WD,loop,Bahnhof\nB9,WD,from-n,Campus\nB9,WD,from-f,Campus\nB9,WD,from-p,Campus\n',
  'calendar.txt': `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nWD,1,1,1,1,1,0,0,${MONDAY},20261204\n`,
  'stop_times.txt': [
    'trip_id,arrival_time,departure_time,stop_id,stop_sequence',
    'loop,13:30:00,13:30:00,A,0', 'loop,13:44:00,13:45:00,B,1', 'loop,13:50:00,13:50:00,C,2', 'loop,13:56:00,13:56:00,B,3',
    'from-n,13:50:00,13:50:00,N,0', 'from-n,13:55:00,13:55:00,Z,1',
    'from-f,13:52:00,13:52:00,F,0', 'from-f,14:02:00,14:02:00,C,1',
    'from-p,13:54:00,13:54:00,P1,0', 'from-p,14:04:00,14:04:00,C,1',
  ].join('\n'),
};

before(async () => {
  setTimeZone('Europe/Berlin');
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'netnou-arrival-'));
  const zipPath = path.join(dir, 'feed.zip');
  fs.writeFileSync(zipPath, makeZip(FEED));
  const file = path.join(dir, 'feed.dataset');
  writeDataset(file, await buildDataset({ zipPath, area: AREA }));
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

test('the stops close by are those with a platform within 400 m of one of the stop\'s, nearest first, the stop itself not', () => {
  const near = timetable.nearbyStations(station('B'));
  assert.deepEqual(near.map(({ station: s }) => timetable.stops.id.get(s)), ['N', 'P']);
  assert.ok(Math.abs(near[0].metres - 300) < 5, `N is ${near[0].metres} m away`);
  assert.ok(Math.abs(near[1].metres - 362) < 5, `P is ${near[1].metres} m away by its nearest platform`);
  // (and further, when asked: F at 456 m)
  assert.deepEqual(timetable.nearbyStations(station('B'), 500).map(({ station: s }) => timetable.stops.id.get(s)), ['N', 'P', 'F']);
  // (Z, 342 m away, where trips only end, is no stop to change to)
  assert.ok(!timetable.nearbyStations(station('B'), 3000).some(({ station: s }) => timetable.stops.id.get(s) === 'Z'));
});
