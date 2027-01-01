// Small networks for the tests of the search for connections (#429) and of
// what is made of its answer (#430): drawn in each test, imported as a feed
// is. Stations lie on one meridian, so how far apart they are is their
// latitudes apart: 0.001° is 111 m. There are no
// footpaths: a walk is reckoned 30 % longer than that. Loaded by a test file, which then has a
// directory for them, gone when its tests are done.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before } from 'node:test';
import { Area } from '../server/lib/area.js';
import { readDataset, writeDataset } from '../server/lib/dataset.js';
import { buildDataset } from '../server/lib/importer.js';
import { Gathering, Snapshot } from '../server/lib/snapshot.js';
import { addDays, serviceDayStart, setTimeZone } from '../server/lib/time.js';
import { Timetable } from '../server/lib/timetable.js';
import { buildWalks } from '../server/lib/walks.js';
import { makeZip } from './helpers.js';

export const MONDAY = '20261116';
let dir;
let made = 0;

before(() => {
  setTimeZone('Europe/Berlin');
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'netnou-journeys-'));
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

/**
 * A timetable of a network drawn as
 *   stops: { id: latitude, or [latitude, parent station id] }
 *   trips: [[line, trip id, ['A 08:00', 'B 08:10/08:11', 'C 08:20:30', …], { block, service }], …]
 *   types: { line: its route_type }
 * every line a bus unless said otherwise, and services WD (Monday to Friday),
 * MO (Mondays) and CLOCKS (the Saturday and Sunday in October on which the clocks go back).
 */
export async function network({ stops, trips, types = {} }) {
  const lines = [...new Set(trips.map(([line]) => line))];
  const feed = {
    'agency.txt': 'agency_id,agency_name,agency_url,agency_timezone\n1,Teststadtwerke,https://example.org,Europe/Berlin\n',
    'stops.txt': ['stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station,platform_code',
      ...Object.entries(stops).map(([id, at]) => {
        const [lat, parent = ''] = Array.isArray(at) ? at : [at];
        const isParent = Object.values(stops).some((other) => Array.isArray(other) && other[1] === id);
        return `${id},${parent || id},${lat},11.00,${isParent ? 1 : 0},${parent},${parent ? id : ''}`;
      })].join('\n'),
    'routes.txt': ['route_id,agency_id,route_short_name,route_type', ...lines.map((line) => `${line},1,${line},${types[line] ?? 3}`)].join('\n'),
    'trips.txt': ['route_id,service_id,trip_id,trip_headsign,block_id', ...trips.map(([line, id, calls, { block = '', service = 'WD' } = {}]) => `${line},${service},${id},${calls.at(-1).split(' ')[0]},${block}`)].join('\n'),
    'calendar.txt': `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nWD,1,1,1,1,1,0,0,${MONDAY},20261204\nMO,1,0,0,0,0,0,0,${MONDAY},20261204\n${trips.some(([, , , more]) => more?.service === 'CLOCKS') ? 'CLOCKS,1,1,1,1,1,1,1,20261024,20261025\n' : ''}`,
    'stop_times.txt': ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...trips.flatMap(([, id, calls]) => calls.map((call, k) => {
      const [stop, times] = call.split(' ');
      const [arr, dep = arr] = times.split('/');
      const full = (time) => (/:.*:/.test(time) ? time : `${time}:00`);
      return `${id},${full(arr)},${full(dep)},${stop},${k}`;
    }))].join('\n'),
  };
  const zipPath = path.join(dir, `feed-${++made}.zip`);
  fs.writeFileSync(zipPath, makeZip(feed));
  const file = path.join(dir, `feed-${made}.bin`);
  const data = await buildDataset({ zipPath, area: Area.fromBbox([49.3, 10.8, 49.7, 11.3]) });
  writeDataset(file, { ...data, walks: buildWalks(data) });
  return new Timetable(readDataset(file));
}

/** Epoch seconds of a time on the Monday, or on a later day: '08:00', '+1 00:30'. */
export const at = (when) => {
  const [, plus = '0', hh, mm] = /^(?:\+(\d+) )?(\d\d):(\d\d)$/.exec(when);
  return serviceDayStart(addDays(MONDAY, +plus)) + +hh * 3600 + +mm * 60;
};

/**
 * Live data: for trips of the Monday their delays at each stop in seconds
 * (null for none), and which of their stops are passed, or that they do not run.
 */
export function live(timetable, trips) {
  const gathered = new Gathering();
  const rows = Object.entries(trips).map(([id, row]) => [timetable.tripIndex.get(id), row]).sort(([a], [b]) => a - b);
  for (const [t, { delays = null, skipped = null, cancelled = false }] of rows) {
    const n = timetable.stopCount(t);
    const delay = delays ?? Array(n).fill(null);
    gathered.put(MONDAY, t, {
      arrDelay: delay, depDelay: delay, arrReported: Uint8Array.from(delay, (d) => (d === null ? 0 : 1)), depReported: new Uint8Array(n),
      skipped: skipped && Uint8Array.from(skipped), cancelled, first: 0, last: n - 1,
    });
  }
  return new Snapshot(gathered.columns({ tripNotes: new Map(), tripSources: new Map(), stationNotes: new Map(), matched: rows.length }));
}
