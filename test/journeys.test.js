// The search for connections between two stations (#429, server/lib/journeys.js),
// on small networks drawn in each test. Stations lie on one meridian, so how far
// apart they are is their latitudes apart: 0.001° is 111 m.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Area } from '../server/lib/area.js';
import { readDataset, writeDataset } from '../server/lib/dataset.js';
import { buildDataset } from '../server/lib/importer.js';
import { Journeys, walkSeconds } from '../server/lib/journeys.js';
import { setTimeZone } from '../server/lib/time.js';
import { Timetable } from '../server/lib/timetable.js';
import { makeZip } from './helpers.js';

const MONDAY = '20261116';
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
 *   trips: [[line, trip id, ['A 08:00', 'B 08:10/08:11', …], { block, service }], …]
 * every line a bus; services WD (Monday to Friday) unless said otherwise.
 */
async function network({ stops, trips }) {
  const lines = [...new Set(trips.map(([line]) => line))];
  const feed = {
    'agency.txt': 'agency_id,agency_name,agency_url,agency_timezone\n1,Teststadtwerke,https://example.org,Europe/Berlin\n',
    'stops.txt': ['stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station,platform_code',
      ...Object.entries(stops).map(([id, at]) => {
        const [lat, parent = ''] = Array.isArray(at) ? at : [at];
        const isParent = Object.values(stops).some((other) => Array.isArray(other) && other[1] === id);
        return `${id},${parent || id},${lat},11.00,${isParent ? 1 : 0},${parent},${parent ? id : ''}`;
      })].join('\n'),
    'routes.txt': ['route_id,agency_id,route_short_name,route_type', ...lines.map((line) => `${line},1,${line},3`)].join('\n'),
    'trips.txt': ['route_id,service_id,trip_id,trip_headsign,block_id', ...trips.map(([line, id, calls, { block = '', service = 'WD' } = {}]) => `${line},${service},${id},${calls.at(-1).split(' ')[0]},${block}`)].join('\n'),
    'calendar.txt': `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nWD,1,1,1,1,1,0,0,${MONDAY},20261204\nMO,1,0,0,0,0,0,0,${MONDAY},20261204\n`,
    'stop_times.txt': ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...trips.flatMap(([, id, calls]) => calls.map((call, k) => {
      const [stop, times] = call.split(' ');
      const [arr, dep = arr] = times.split('/');
      return `${id},${arr}:00,${dep}:00,${stop},${k}`;
    }))].join('\n'),
  };
  const zipPath = path.join(dir, `feed-${++made}.zip`);
  fs.writeFileSync(zipPath, makeZip(feed));
  const file = path.join(dir, `feed-${made}.bin`);
  writeDataset(file, await buildDataset({ zipPath, area: Area.fromBbox([49.3, 10.8, 49.7, 11.3]) }));
  return new Timetable(readDataset(file));
}

test('a walk takes its straight line 30 % longer at the pace, in whole minutes; a pace not offered is 5 km/h', () => {
  assert.equal(walkSeconds(186, 5), 180);
  assert.equal(walkSeconds(1000, 3), 1560);
  assert.equal(walkSeconds(1000, 7), 720);
  assert.equal(walkSeconds(186, 9), walkSeconds(186, 5));
  assert.equal(walkSeconds(186, 4.5), walkSeconds(186, 5));
  assert.equal(walkSeconds(0, 5), 0);
});

test('the trips of a stop sequence are one route in the order they leave; one that overtakes another starts a route of its own', async () => {
  const timetable = await network({
    stops: { A: 49.40, B: 49.42, C: 49.44 },
    trips: [
      ['4', 'slow', ['A 08:00', 'B 08:20', 'C 08:40']],
      ['4', 'fast', ['A 08:05', 'B 08:15', 'C 08:25']],
      ['4', 'next', ['A 08:30', 'B 08:50', 'C 09:10']],
      ['9', 'once', ['C 09:00', 'A 09:30']],
    ],
  });
  const journeys = new Journeys(timetable);
  const route = (id) => journeys.routeOfTrip[timetable.tripIndex.get(id)];
  assert.notEqual(route('fast'), route('slow'));
  assert.equal(route('next'), route('slow'));
  assert.notEqual(route('once'), route('slow'));
  assert.equal(journeys.routeCount, 3);
  // (in each route the trips in the order they leave)
  assert.deepEqual(journeys.tripsOfRoute(route('slow')).map((t) => timetable.tripId(t)), ['slow', 'next']);
});

test('stations whose nearest platforms are within 1 km can be walked between, both ways, with the metres between those platforms', async () => {
  // B has two platforms; Z's own point is 1.2 km north of B, its platform 879 m from B2;
  // F is 1.08 km from B2; E, 557 m south of B1, is only arrived at
  const timetable = await network({
    stops: { A: 49.40, B: [49.42], B1: [49.4200, 'B'], B2: [49.4202, 'B'], Z: [49.4308], Z1: [49.4281, 'Z'], F: 49.4299, E: 49.4150, D: 49.46 },
    trips: [
      ['4', 'a-b', ['A 08:00', 'B1 08:10']],
      ['5', 'b-d', ['B2 08:20', 'D 08:40']],
      ['6', 'z-d', ['Z1 08:30', 'D 08:50']],
      ['7', 'f-d', ['F 08:30', 'D 08:55']],
      ['8', 'a-e', ['A 09:00', 'E 09:10']],
    ],
  });
  const journeys = new Journeys(timetable);
  const station = (id) => timetable.stopIndex.get(id);
  const walks = (id) => Object.fromEntries(journeys.walksOf(station(id)).map((walk) => [timetable.stops.id.get(walk.station), walk.metres]));
  assert.deepEqual(walks('B'), { Z: 879, E: 557 });
  assert.deepEqual(walks('Z'), { B: 879, F: 200 });
  assert.deepEqual(walks('E'), { B: 557 });
  assert.deepEqual(walks('A'), {});
});
