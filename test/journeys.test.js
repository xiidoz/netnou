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
import { answerOf, stationFor } from '../server/lib/journeys-thread.js';
import { countedMetres, Journeys, paceOf, walkSeconds } from '../server/lib/journeys.js';
import { Gathering, Snapshot } from '../server/lib/snapshot.js';
import { addDays, localClock, serviceDayStart, setTimeZone } from '../server/lib/time.js';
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

test('a walk is as long as its minutes are counted from: the straight line 30 % longer, to 10 m, at least 10', () => {
  assert.equal(countedMetres(390), 510);
  assert.equal(countedMetres(606), 790);
  assert.equal(countedMetres(601), 780);
  assert.equal(countedMetres(3), 10);
  assert.equal(countedMetres(0), 10);
});

test('a pace asked for is one of 3 to 7 km/h; any other, or none, is 5', () => {
  assert.deepEqual(['3', '4', '5', '6', '7'].map(paceOf), [3, 4, 5, 6, 7]);
  assert.deepEqual(['9', '2', '4.5', '', 'x', null].map(paceOf), [5, 5, 5, 5, 5, 5]);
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

/** Epoch seconds of a time on the Monday, or on a later day: '08:00', '+1 00:30'. */
const at = (when) => {
  const [, plus = '0', hh, mm] = /^(?:\+(\d+) )?(\d\d):(\d\d)$/.exec(when);
  return serviceDayStart(addDays(MONDAY, +plus)) + +hh * 3600 + +mm * 60;
};
const clock = (epoch) => `${localClock(epoch).slice(0, 2)}:${localClock(epoch).slice(2)}`;

/** A journey in words: '4 A 08:00 B 08:10, walk B Z 9, X Z1 08:20 W 09:00'. */
function said(timetable, journey) {
  const id = (stop) => timetable.stops.id.get(stop);
  return journey.legs.map(({ ride, walk }) => {
    if (walk) return `walk ${id(walk.from)} ${id(walk.to)} ${walk.seconds / 60}`;
    const stops = timetable.stopsOf(ride.t);
    const line = timetable.lineName(timetable.tripRoute[ride.t]);
    return `${ride.rideOn ? 'on ' : ''}${line} ${id(stops[ride.board])} ${clock(ride.dep)} ${id(stops[ride.alight])} ${clock(ride.arr)}`;
  }).join(', ');
}

/** The search's answer with the earliest arrival, in words. */
function fastest(timetable, journeys, { from, to, since, change = 60, pace = 5, realtime = null }) {
  const found = journeys.search({ from: timetable.stopIndex.get(from), to: timetable.stopIndex.get(to), since: at(since), change, pace, realtime });
  return found.length ? said(timetable, found.at(-1)) : null;
}

/**
 * Live data: for trips of the Monday their delays at each stop in seconds
 * (null for none), and which of their stops are passed, or that they do not run.
 */
function live(timetable, trips) {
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

const LINE = { A: 49.40, B: 49.42, C: 49.44, D: 49.46 };

test('one ride where one goes through; a change takes the minutes to change, and never a departure in the minute of the arrival', async () => {
  const timetable = await network({
    stops: LINE,
    trips: [
      ['4', 'a1', ['A 08:00', 'B 08:10', 'C 08:20']],
      ['9', 'b0', ['B 08:10', 'D 08:25']],
      ['9', 'b1', ['B 08:11', 'D 08:26']],
      ['9', 'b2', ['B 08:12', 'D 08:30']],
      ['9', 'b3', ['B 08:32', 'D 08:50']],
    ],
  });
  const journeys = new Journeys(timetable);
  assert.equal(fastest(timetable, journeys, { from: 'A', to: 'C', since: '07:55' }), '4 A 08:00 C 08:20');
  assert.equal(fastest(timetable, journeys, { from: 'A', to: 'D', since: '07:55', change: 60 }), '4 A 08:00 B 08:10, 9 B 08:11 D 08:26');
  assert.equal(fastest(timetable, journeys, { from: 'A', to: 'D', since: '07:55', change: 120 }), '4 A 08:00 B 08:10, 9 B 08:12 D 08:30');
  assert.equal(fastest(timetable, journeys, { from: 'A', to: 'D', since: '07:55', change: 180 }), '4 A 08:00 B 08:10, 9 B 08:32 D 08:50');
  // (on the last day of the timetable after the last trip: no journey)
  assert.equal(fastest(timetable, journeys, { from: 'A', to: 'D', since: '+18 09:00' }), null);
});

test('a change with a walk takes the walk and then the minutes to change; a walk at the start or the end the walk alone; the walk is as long as the pace', async () => {
  // Z1, the platform of Z, is 557 m from B: 9 minutes at 5 km/h, 15 at 3, 7 at 7
  const timetable = await network({
    stops: { A: 49.40, B: 49.42, Z: [49.4308], Z1: [49.4250, 'Z'], W: 49.50 },
    trips: [
      ['4', 'a1', ['A 08:00', 'B 08:10']],
      ['X', 'x1', ['Z1 08:20', 'W 09:00']],
      ['X', 'x2', ['Z1 09:20', 'W 10:00']],
    ],
  });
  const journeys = new Journeys(timetable);
  assert.equal(fastest(timetable, journeys, { from: 'A', to: 'W', since: '07:55', change: 60 }), '4 A 08:00 B 08:10, walk B Z 9, X Z1 08:20 W 09:00');
  assert.equal(fastest(timetable, journeys, { from: 'A', to: 'W', since: '07:55', change: 120 }), '4 A 08:00 B 08:10, walk B Z 9, X Z1 09:20 W 10:00');
  assert.equal(fastest(timetable, journeys, { from: 'A', to: 'W', since: '07:55', change: 60, pace: 3 }), '4 A 08:00 B 08:10, walk B Z 15, X Z1 09:20 W 10:00');
  assert.equal(fastest(timetable, journeys, { from: 'A', to: 'W', since: '07:55', change: 60, pace: 7 }), '4 A 08:00 B 08:10, walk B Z 7, X Z1 08:20 W 09:00');
  // (at the start: the walk alone, whatever the minutes to change)
  assert.equal(fastest(timetable, journeys, { from: 'B', to: 'W', since: '08:10', change: 600 }), 'walk B Z 9, X Z1 08:20 W 09:00');
  // (at the end likewise)
  assert.equal(fastest(timetable, journeys, { from: 'A', to: 'Z', since: '07:55', change: 600 }), '4 A 08:00 B 08:10, walk B Z 9');
});

test('live data: a late feeder misses its change; a late trip is taken though its timetable time had passed, and one now leaving before it first', async () => {
  const timetable = await network({
    stops: LINE,
    trips: [
      ['4', 'a1', ['A 08:00', 'B 08:10']],
      ['9', 'b0', ['B 08:08', 'D 08:28']],
      ['9', 'b1', ['B 08:12', 'D 08:30']],
      ['9', 'b2', ['B 08:20', 'D 08:40']],
      ['9', 'b3', ['B 08:32', 'D 08:50']],
    ],
  });
  const journeys = new Journeys(timetable);
  const ask = (realtime) => fastest(timetable, journeys, { from: 'A', to: 'D', since: '07:55', change: 120, realtime });
  assert.equal(ask(null), '4 A 08:00 B 08:10, 9 B 08:12 D 08:30');
  // (the feeder 4 minutes late: there 08:14, b1 at 08:12 gone, b2)
  assert.equal(ask(live(timetable, { a1: { delays: [0, 240] } })), '4 A 08:00 B 08:14, 9 B 08:20 D 08:40');
  // (b0 due at 08:08 but 5 minutes late: 08:13, after the 2 minutes to change)
  assert.equal(ask(live(timetable, { b0: { delays: [300, 300] }, b1: { delays: [900, 900] } })), '4 A 08:00 B 08:10, 9 B 08:13 D 08:33');
  // (b1 a quarter of an hour late: b2, due after it, leaves first)
  assert.equal(ask(live(timetable, { b1: { delays: [900, 900] } })), '4 A 08:00 B 08:10, 9 B 08:20 D 08:40');
});

test('live data: a trip running early is taken though no trip as planned gets there that fast', async () => {
  // (X → D is planned to take 30 minutes; the direct bus is planned to be quicker)
  const timetable = await network({
    stops: { A: 49.40, X: 49.42, M: 49.44, D: 49.46 },
    trips: [
      ['Z', 'z1', ['A 07:50', 'D 08:12']],
      ['4', 'a1', ['A 07:50', 'X 08:00']],
      ['9', 't2', ['X 08:01', 'M 08:16', 'D 08:31']],
    ],
  });
  const journeys = new Journeys(timetable);
  const ask = (realtime) => fastest(timetable, journeys, { from: 'A', to: 'D', since: '07:45', realtime });
  assert.equal(ask(null), 'Z A 07:50 D 08:12');
  // (t2 ten minutes early at M and 22 at D: there at 08:09)
  assert.equal(ask(live(timetable, { t2: { delays: [0, -600, -1320] } })), '4 A 07:50 X 08:00, 9 X 08:01 D 08:09');
});

test('live data: a trip whose times go back on the way, at M before it left X, is still taken where it arrives in time', async () => {
  const timetable = await network({
    stops: { A: 49.40, X: 49.42, M: 49.44, D: 49.46 },
    trips: [
      ['Z', 'z1', ['A 07:50', 'D 08:12']],
      ['4', 'a1', ['A 07:50', 'X 08:00']],
      ['9', 't2', ['X 08:01', 'M 08:16', 'D 08:31']],
    ],
  });
  const journeys = new Journeys(timetable);
  // (t2 at M 07:49 by the live data, at D 08:09: eight minutes from X)
  const realtime = live(timetable, { t2: { delays: [0, -1620, -1320] } });
  assert.equal(fastest(timetable, journeys, { from: 'A', to: 'D', since: '07:45', realtime }), '4 A 07:50 X 08:00, 9 X 08:01 D 08:09');
});

test('a cancelled trip is not taken, nor is anybody let on or off at a stop a trip passes', async () => {
  const timetable = await network({
    // (the buses come from F, south of A, where the trams do not go)
    stops: { ...LINE, F: 49.38 },
    trips: [
      ['4', 'a1', ['A 08:00', 'B 08:10', 'C 08:20']],
      ['4', 'a2', ['A 08:30', 'B 08:40', 'C 08:50']],
      ['9', 'b1', ['F 08:05', 'B 08:12', 'D 08:30']],
      ['9', 'b2', ['F 08:25', 'B 08:32', 'D 08:50']],
    ],
  });
  const journeys = new Journeys(timetable);
  const ask = (to, realtime) => fastest(timetable, journeys, { from: 'A', to, since: '07:55', realtime });
  assert.equal(ask('D', null), '4 A 08:00 B 08:10, 9 B 08:12 D 08:30');
  assert.equal(ask('D', live(timetable, { b1: { cancelled: true } })), '4 A 08:00 B 08:10, 9 B 08:32 D 08:50');
  assert.equal(ask('D', live(timetable, { b1: { skipped: [0, 1, 0] } })), '4 A 08:00 B 08:10, 9 B 08:32 D 08:50');
  assert.equal(ask('B', live(timetable, { a1: { skipped: [0, 1, 0] } })), '4 A 08:30 B 08:40');
});

test('shortly after midnight the trips of the service day before are taken at their real times', async () => {
  const timetable = await network({
    stops: LINE,
    trips: [['N', 'night', ['A 24:40', 'B 24:50']], ['4', 'day', ['A 05:00', 'B 05:10']]],
  });
  const journeys = new Journeys(timetable);
  const found = journeys.search({ from: timetable.stopIndex.get('A'), to: timetable.stopIndex.get('B'), since: at('+1 00:30'), change: 60, pace: 5, realtime: null });
  assert.equal(said(timetable, found.at(-1)), 'N A 00:40 B 00:50');
  assert.equal(found.at(-1).legs[0].ride.date, MONDAY);
  assert.equal(found.at(-1).departure, at('+1 00:40'));
  assert.equal(found.at(-1).arrival, at('+1 00:50'));
});

test('riding on in the same vehicle, the next trip of its block, is no change and takes no minutes to change', async () => {
  const timetable = await network({
    stops: LINE,
    trips: [
      ['4', 'r1', ['A 08:00', 'B 08:10'], { block: 'K' }],
      ['5', 'r2', ['B 08:10', 'C 08:20'], { block: 'K' }],
      ['5', 'r3', ['B 08:40', 'C 08:50']],
    ],
  });
  const journeys = new Journeys(timetable);
  const found = journeys.search({ from: timetable.stopIndex.get('A'), to: timetable.stopIndex.get('C'), since: at('07:55'), change: 300, pace: 5, realtime: null });
  assert.equal(said(timetable, found.at(-1)), '4 A 08:00 B 08:10, on 5 B 08:10 C 08:20');
  assert.equal(found.at(-1).rides, 1);
});

/** The connections of an answer, in words. */
function connections(timetable, journeys, { from, to, since, change = 60, pace = 5, realtime = null }) {
  const answer = journeys.connections({ from: timetable.stopIndex.get(from), to: timetable.stopIndex.get(to), since: typeof since === 'number' ? since : at(since), change, pace, realtime });
  return { ...answer, said: answer.connections.map((connection) => said(timetable, connection)) };
}

test('a connection with one change more is offered as well only where it arrives at least 10 minutes earlier', async () => {
  const withChange = (arrives) => network({
    stops: LINE,
    trips: [
      ['D', 'direct', ['A 08:00', 'D 09:00']],
      ['4', 'a1', ['A 08:00', 'B 08:10']],
      ['9', 'b1', ['B 08:12', `D ${arrives}`]],
    ],
  });
  for (const [arrives, offered] of [['08:51', ['D A 08:00 D 09:00']], ['08:50', ['4 A 08:00 B 08:10, 9 B 08:12 D 08:50', 'D A 08:00 D 09:00']]]) {
    const timetable = await withChange(arrives);
    const answer = connections(timetable, new Journeys(timetable), { from: 'A', to: 'D', since: '07:55' });
    assert.deepEqual(answer.said.filter((words) => words.includes('08:00')), offered, arrives);
    assert.equal(answer.connections.find((c) => c.legs.length === 1).changes, 0);
  }
});

test('a connection leaves as late as it can and still arrive as early, not with a long wait on the way', async () => {
  const timetable = await network({
    stops: LINE,
    trips: [
      ['4', 'a1', ['A 07:40', 'B 07:50']],
      ['4', 'a2', ['A 08:00', 'B 08:10']],
      ['4', 'a3', ['A 08:20', 'B 08:30']],
      ['4', 'a4', ['A 08:40', 'B 08:50']],
      ['IC', 'ic', ['B 08:35', 'D 09:15']],
    ],
  });
  const answer = connections(timetable, new Journeys(timetable), { from: 'A', to: 'D', since: '07:35' });
  assert.deepEqual(answer.said, ['4 A 08:20 B 08:30, IC B 08:35 D 09:15']);
  assert.equal(answer.connections[0].departure, at('08:20'));
  assert.equal(answer.connections[0].arrival, at('09:15'));
  assert.equal(answer.connections[0].changes, 1);
});

test('leaving as late as one can counts riding on in the same vehicle: an earlier trip that arrives no sooner is not offered', async () => {
  const timetable = await network({
    stops: LINE,
    trips: [
      ['Z', 'z1', ['A 09:50', 'C 10:40']],
      ['4', 'x1', ['A 10:00', 'B 10:20'], { block: 'K' }],
      ['5', 'y1', ['B 10:25', 'C 10:40'], { block: 'K' }],
    ],
  });
  const answer = connections(timetable, new Journeys(timetable), { from: 'A', to: 'C', since: '09:45' });
  assert.deepEqual(answer.said, ['4 A 10:00 B 10:20, on 5 B 10:25 C 10:40']);
});

// Leaving as late as one can, where the search the earliest way there does not
// see the later departure: no connection is offered that leaves earlier and
// arrives later than another.

test('leaving as late as one can: by the live data a trip that leaves later gets to the change first', async () => {
  const timetable = await network({
    stops: { O: 49.40, M: 49.42, S: 49.44, D: 49.46 },
    trips: [
      ['R', 'T1', ['O 08:03', 'M 08:13']],
      ['R', 'T2', ['O 08:05', 'M 08:15']],
      ['Q', 'V1', ['M 08:17', 'D 08:40']],
      ['Q', 'V2', ['M 08:25', 'D 08:55']],
      ['P1', 'p1', ['O 08:01', 'S 08:20']],
      ['P2', 'p2', ['S 08:25', 'D 08:50']],
    ],
  });
  // (T1 ten minutes late at M: T2, leaving after it, is there first)
  const realtime = live(timetable, { T1: { delays: [0, 600] } });
  const answer = connections(timetable, new Journeys(timetable), { from: 'O', to: 'D', since: '07:58', realtime });
  assert.deepEqual(answer.said, ['R O 08:05 M 08:15, Q M 08:17 D 08:40']);
});

test('leaving as late as one can: a walk to a stop where the trip that comes first passes', async () => {
  const timetable = await network({
    // (S1 a walk of 8 minutes from O)
    stops: { O: 49.40, S1: 49.4045, P: 49.43, D: 49.46, Q: 49.50 },
    trips: [
      ['R', 'T', ['O 08:00', 'S1 08:10', 'P 08:20']],
      ['R', 'T2', ['O 08:03', 'S1 08:13', 'P 08:23']],
      ['W', 'w1', ['P 08:25', 'D 08:40']],
      ['A1', 'a1', ['O 08:01', 'Q 08:20']],
      ['A2', 'a2', ['Q 08:25', 'D 08:45']],
    ],
  });
  // (T passes P, T2 passes O)
  const realtime = live(timetable, { T: { skipped: [0, 0, 1] }, T2: { skipped: [1, 0, 0] } });
  const answer = connections(timetable, new Journeys(timetable), { from: 'O', to: 'D', since: '07:58', realtime });
  assert.deepEqual(answer.said, ['walk O S1 8, R S1 08:13 P 08:23, W P 08:25 D 08:40']);
});

test('leaving as late as one can: riding on in a vehicle that is not the first to get to where it rides on', async () => {
  const timetable = await network({
    stops: { A: 49.40, B: 49.42, E: 49.44, X: 49.46, D: 49.48, S: 49.50, Z: 49.52 },
    trips: [
      ['r', 'T0', ['A 08:00', 'B 08:05', 'E 08:10'], { block: 'K0' }],
      ['r', 'T1', ['A 08:10', 'B 08:15', 'E 08:20'], { block: 'K1' }],
      ['n0', 'N0', ['E 08:12', 'Z 08:30'], { block: 'K0' }],
      ['n1', 'N1', ['E 08:25', 'X 08:45'], { block: 'K1' }],
      ['w', 'W', ['A 08:02', 'X 08:50']],
      ['y', 'Y1', ['X 08:47', 'D 08:52']],
      ['y', 'Y2', ['X 09:30', 'D 09:35']],
      ['p1', 'P1', ['A 08:01', 'S 08:20']],
      ['p2', 'P2', ['S 08:25', 'D 08:55']],
    ],
  });
  const answer = connections(timetable, new Journeys(timetable), { from: 'A', to: 'D', since: '07:58' });
  assert.deepEqual(answer.said, ['r A 08:10 E 08:20, on n1 E 08:25 X 08:45, y X 08:47 D 08:52']);
});

test('up to five connections in the order they leave, and where to ask for the next ones; fewer where the 24 hours hold no more', async () => {
  const hourly = ['06', '07', '08', '09', '10', '11', '12'].map((hh) => ['4', `h${hh}`, [`A ${hh}:00`, `B ${hh}:10`]]);
  const timetable = await network({ stops: LINE, trips: [...hourly, ['9', 'm1', ['A 06:30', 'C 06:50'], { service: 'MO' }], ['9', 'm2', ['A 09:30', 'C 09:50'], { service: 'MO' }], ['9', 'm3', ['A 12:30', 'C 12:50'], { service: 'MO' }]] });
  const journeys = new Journeys(timetable);
  const first = connections(timetable, journeys, { from: 'A', to: 'B', since: '05:30' });
  assert.deepEqual(first.said, ['4 A 06:00 B 06:10', '4 A 07:00 B 07:10', '4 A 08:00 B 08:10', '4 A 09:00 B 09:10', '4 A 10:00 B 10:10']);
  assert.equal(first.later, at('10:01'));
  const next = connections(timetable, journeys, { from: 'A', to: 'B', since: first.later });
  assert.deepEqual(next.said.slice(0, 2), ['4 A 11:00 B 11:10', '4 A 12:00 B 12:10']);
  // (on Mondays only: three in the 24 hours, and no more to ask for)
  const monday = connections(timetable, journeys, { from: 'A', to: 'C', since: '05:30' });
  assert.deepEqual(monday.said, ['9 A 06:30 C 06:50', '9 A 09:30 C 09:50', '9 A 12:30 C 12:50']);
  assert.equal(monday.later, null);
});

test('the five that leave first: one with fewer changes found far ahead does not take the place of earlier ones', async () => {
  // (the direct bus at 16:00 is found by the first search already, as the one with fewest changes)
  const trips = [['D', 'direct', ['A 16:00', 'D 18:00']]];
  for (let hour = 8; hour <= 14; hour++) {
    trips.push(['4', `a${hour}`, [`A ${hour}:00`, `B ${hour}:10`]], ['9', `b${hour}`, [`B ${hour}:15`, `D ${hour}:45`]]);
  }
  const timetable = await network({ stops: LINE, trips: trips.map(([line, id, calls, more]) => [line, id, calls.map((call) => call.replace(/ (\d):/, ' 0$1:')), more]) });
  const answer = connections(timetable, new Journeys(timetable), { from: 'A', to: 'D', since: '07:55' });
  assert.deepEqual(answer.connections.map((c) => clock(c.departure)), ['08:00', '09:00', '10:00', '11:00', '12:00']);
  assert.equal(answer.later, at('12:01'));
});

test('where the destination is a walk away, the walk is given apart, and the rides as well', async () => {
  // (A2 601 m north of A: 10 minutes at 5 km/h)
  const timetable = await network({ stops: { A: 49.40, A2: 49.4054 }, trips: [['4', 'a1', ['A 08:10', 'A2 08:12']]] });
  const answer = connections(timetable, new Journeys(timetable), { from: 'A', to: 'A2', since: '08:00' });
  assert.deepEqual(answer.walk, { metres: 601, seconds: 600 });
  assert.deepEqual(answer.said, ['4 A 08:10 A2 08:12']);
  // (the other way: the walk, and no ride)
  const far = connections(timetable, new Journeys(timetable), { from: 'A2', to: 'A', since: '08:00' });
  assert.deepEqual(far.walk, { metres: 601, seconds: 600 });
  assert.deepEqual(far.said, []);
});

test('the answer names each ride and walk: stations, platforms, times as planned with the delays apart, the minutes to change and to walk', async () => {
  // (Z 557 m north of B: 9 minutes at 5 km/h; z1 and c1 are one vehicle)
  const timetable = await network({
    stops: { A: 49.40, A1: [49.40, 'A'], B: 49.42, B1: [49.42, 'B'], Z: 49.425, Z1: [49.425, 'Z'], C: 49.45, C1: [49.45, 'C'], D: 49.47, D1: [49.47, 'D'] },
    trips: [
      ['4', 'a1', ['A1 08:00', 'B1 08:10']],
      ['9', 'z1', ['Z1 08:25', 'C1 08:40'], { block: 'K' }],
      ['7', 'c1', ['C1 08:42', 'D1 09:00'], { block: 'K' }],
    ],
  });
  const realtime = live(timetable, { a1: { delays: [null, 120] } });
  const result = new Journeys(timetable).connections({ from: timetable.stopIndex.get('A'), to: timetable.stopIndex.get('D'), since: at('07:55'), change: 60, pace: 5, realtime });
  const answer = answerOf(timetable, result, at('07:50'));
  assert.equal(answer.now, at('07:50'));
  assert.equal(answer.walk, null);
  const [first] = answer.connections;
  assert.deepEqual({ ...first, legs: undefined }, { departure: at('08:00'), arrival: at('09:00'), changes: 1, legs: undefined });
  assert.deepEqual(first.legs, [
    {
      kind: 'ride', trip: `a1_${MONDAY}`, line: '4', mode: 'bus', to: 'B1',
      from: { station: 'A', name: 'A', platform: 'A1', dep: at('08:00'), depDelay: null },
      until: { station: 'B', name: 'B', platform: 'B1', arr: at('08:10'), arrDelay: 120 },
      change: null, rideOn: false,
    },
    { kind: 'walk', from: { station: 'B', name: 'B' }, to: { station: 'Z', name: 'Z' }, metres: 720, minutes: 9 },
    {
      // (in at 08:12, 9 minutes' walk: 4 minutes before 08:25)
      kind: 'ride', trip: `z1_${MONDAY}`, line: '9', mode: 'bus', to: 'C1',
      from: { station: 'Z', name: 'Z', platform: 'Z1', dep: at('08:25'), depDelay: null },
      until: { station: 'C', name: 'C', platform: 'C1', arr: at('08:40'), arrDelay: null },
      change: 4, rideOn: false,
    },
    {
      kind: 'ride', trip: `c1_${MONDAY}`, line: '7', mode: 'bus', to: 'D1',
      from: { station: 'C', name: 'C', platform: 'C1', dep: at('08:42'), depDelay: null },
      until: { station: 'D', name: 'D', platform: 'D1', arr: at('09:00'), arrDelay: null },
      change: null, rideOn: true,
    },
  ]);
});

test('a ride says where its stop has the line\'s name in two kinds, for a badge that says the kind (#430)', async () => {
  const timetable = await network({ stops: { A: 49.40, B: 49.42, C: 49.45 }, trips: [['4', 'a1', ['A 08:00', 'B 08:10']], ['7', 'b1', ['B 08:20', 'C 08:30']]] });
  const result = new Journeys(timetable).connections({ from: timetable.stopIndex.get('A'), to: timetable.stopIndex.get('C'), since: at('07:55'), change: 60, pace: 5, realtime: null });
  const asked = [];
  const { connections: [first] } = answerOf(timetable, result, at('07:50'), (station, line) => { asked.push([station, line]); return line === '7'; });
  assert.deepEqual(first.legs.map(({ line, twoKinds }) => [line, twoKinds ?? null]), [['4', null], ['7', true]]);
  assert.deepEqual(asked, [['A', '4'], ['B', '7']]);
});

test('where the destination is a walk away, the answer gives the walk in minutes', async () => {
  const timetable = await network({ stops: { A: 49.40, A2: 49.4054 }, trips: [['4', 'a1', ['A 08:10', 'A2 08:12']]] });
  const result = new Journeys(timetable).connections({ from: timetable.stopIndex.get('A2'), to: timetable.stopIndex.get('A'), since: at('08:00'), change: 60, pace: 5, realtime: null });
  assert.deepEqual(answerOf(timetable, result, at('08:00')), { now: at('08:00'), connections: [], walk: { metres: 780, minutes: 10 }, later: null });
});

test('a station is asked for by its id; a platform, or an id the timetable does not have, is no station', async () => {
  const timetable = await network({ stops: { A: 49.40, A1: [49.40, 'A'], B: 49.42 }, trips: [['4', 'a1', ['A1 08:00', 'B 08:10']]] });
  assert.equal(stationFor(timetable, 'A'), timetable.stopIndex.get('A'));
  assert.equal(stationFor(timetable, 'B'), timetable.stopIndex.get('B'));
  assert.equal(stationFor(timetable, 'A1'), null);
  assert.equal(stationFor(timetable, 'nope'), null);
});
