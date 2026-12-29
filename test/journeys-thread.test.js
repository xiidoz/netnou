// The search for connections in a thread of its own (#429,
// server/lib/journeys-thread.js): it lays the search over the bytes of the
// dataset that threads share, takes one question at a time and keeps answers
// a while. What reaches the thread is watched through the worker it is given.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { after, before, test } from 'node:test';
import { Area } from '../server/lib/area.js';
import { datasetFrom, loadDataset, writeDataset } from '../server/lib/dataset.js';
import { buildDataset } from '../server/lib/importer.js';
import { JourneyThread } from '../server/lib/journeys-thread.js';
import { Gathering, Snapshot } from '../server/lib/snapshot.js';
import { serviceDayStart, setTimeZone } from '../server/lib/time.js';
import { Timetable } from '../server/lib/timetable.js';
import { makeZip } from './helpers.js';

const MONDAY = '20261116';
let dir;
let file;

// Line U1 from A by B to C every 10 minutes from 06:00 to 21:50.
before(async () => {
  setTimeZone('Europe/Berlin');
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'netnou-journeys-thread-'));
  const clock = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00`;
  const trips = [];
  const times = [];
  for (let start = 6 * 60; start < 22 * 60; start += 10) {
    trips.push(`U1,WD,u${start}`);
    ['A', 'B', 'C'].forEach((stop, k) => times.push(`u${start},${clock(start + 5 * k)},${clock(start + 5 * k)},${stop},${k}`));
  }
  const zipPath = path.join(dir, 'feed.zip');
  fs.writeFileSync(zipPath, makeZip({
    'agency.txt': 'agency_id,agency_name,agency_url,agency_timezone\n1,Teststadtwerke,https://example.org,Europe/Berlin\n',
    'stops.txt': 'stop_id,stop_name,stop_lat,stop_lon\nA,A,49.40,11.00\nB,B,49.42,11.00\nC,C,49.44,11.00\n',
    'routes.txt': 'route_id,agency_id,route_short_name,route_type\nU1,1,U1,1\n',
    'trips.txt': ['route_id,service_id,trip_id', ...trips].join('\n'),
    'calendar.txt': `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nWD,1,1,1,1,1,0,0,${MONDAY},20261204\n`,
    'stop_times.txt': ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...times].join('\n'),
  }));
  file = path.join(dir, 'feed.bin');
  writeDataset(file, await buildDataset({ zipPath, area: Area.fromBbox([49.3, 10.8, 49.7, 11.3]) }));
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

/** The timetable over bytes that threads share; each call another one. */
function load() {
  const shared = loadDataset(file);
  return new Timetable(datasetFrom(shared), shared);
}

/** A thread whose workers are watched: what is posted to them, and how many were started. */
function watched(getTimetable, options = {}) {
  const seen = { workers: 0, questions: [], realtime: [] };
  const makeWorker = (url, init) => {
    const worker = new Worker(url, init);
    seen.workers++;
    const post = worker.postMessage.bind(worker);
    worker.postMessage = (message, transfer) => {
      if ('question' in message) seen.questions.push(message.question);
      if ('realtime' in message) seen.realtime.push(message.realtime);
      post(message, transfer);
    };
    return worker;
  };
  const thread = new JourneyThread({ getTimetable, makeWorker, ...options });
  return { thread, seen };
}

const at = (clock) => serviceDayStart(MONDAY) + Number(clock.slice(0, 2)) * 3600 + Number(clock.slice(3)) * 60;
const question = (timetable, clock) => ({ from: timetable.stopIndex.get('A'), to: timetable.stopIndex.get('C'), since: at(clock), change: 60, pace: 5, longest: 10 });

/** A snapshot with trip u480 (08:00) late by `minutes` at every stop. */
function late(timetable, minutes) {
  const gathered = new Gathering();
  const delay = [minutes * 60, minutes * 60, minutes * 60];
  gathered.put(MONDAY, timetable.tripIndex.get('u480'), {
    arrDelay: delay, depDelay: delay, arrReported: new Uint8Array([1, 1, 1]), depReported: new Uint8Array(3),
    skipped: null, cancelled: false, first: 0, last: 2,
  });
  return new Snapshot(gathered.columns({ tripNotes: new Map(), tripSources: new Map(), stationNotes: new Map(), matched: 1 }));
}

test('questions are answered in the order asked, each for the timetable it was asked for', async () => {
  const timetable = load();
  const { thread } = watched(() => timetable);
  try {
    const order = [];
    const first = thread.ask(question(timetable, '08:00'), null).then((answer) => (order.push('08:00'), answer));
    const second = thread.ask(question(timetable, '09:00'), null).then((answer) => (order.push('09:00'), answer));
    const [a, b] = await Promise.all([first, second]);
    assert.deepEqual(order, ['08:00', '09:00']);
    assert.equal(a.timetable, timetable);
    assert.equal(a.connections.length, 5);
    assert.equal(a.connections[0].departure, at('08:00'));
    assert.equal(a.connections[0].arrival, at('08:10'));
    assert.equal(a.later, at('08:41'));
    assert.equal(b.connections[0].departure, at('09:00'));
  } finally {
    thread.reset();
  }
});

test('the same question within the time answers are kept reaches the thread once, and again after it', async (t) => {
  // (the clock by hand: on a busy machine the first answer alone can take longer than one is kept)
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const timetable = load();
  const { thread, seen } = watched(() => timetable, { cacheMs: 200 });
  try {
    const q = question(timetable, '08:00');
    await thread.ask(q, null);
    // (the same minute is the same question)
    await thread.ask({ ...q, since: q.since + 30 }, null);
    assert.equal(seen.questions.length, 1);
    await thread.ask({ ...q, pace: 3 }, null);
    assert.equal(seen.questions.length, 2);
    // (as is one with another longest walk, #449)
    await thread.ask({ ...q, longest: 20 }, null);
    assert.deepEqual(seen.questions.map(({ longest }) => longest), [10, 10, 20]);
    t.mock.timers.tick(250);
    await thread.ask(q, null);
    assert.equal(seen.questions.length, 4);
  } finally {
    thread.reset();
  }
});

test('to be there by a time, those before one and the last ones of a night are questions of their own (#470)', async () => {
  const timetable = load();
  const { thread, seen } = watched(() => timetable);
  try {
    const q = question(timetable, '08:00');
    const [plain, by, before, last] = await Promise.all([{}, { arriveBy: at('10:30') }, { before: at('10:30') }, { night: MONDAY }].map((more) => thread.ask({ ...q, ...more }, null)));
    assert.equal(seen.questions.length, 4);
    assert.deepEqual([plain.connections.length, plain.inTime, plain.last], [5, undefined, undefined]);
    assert.deepEqual([by.connections.at(-1).departure, by.inTime], [at('10:20'), true]);
    assert.deepEqual([before.connections.at(-1).departure, before.earlier], [at('10:20'), at('09:40')]);
    assert.deepEqual([last.connections.at(-1).departure, last.last], [at('21:50'), { until: at('06:00') + 86400 }]);
  } finally {
    thread.reset();
  }
});

test('a search without a kind of transport is a question of its own, and the thread knows the kinds of the trips (#457)', async () => {
  const timetable = load();
  const { thread, seen } = watched(() => timetable);
  try {
    const q = question(timetable, '08:00');
    const [all, bus, subway] = await Promise.all([[], ['bus'], ['subway']].map((without) => thread.ask({ ...q, without }, null)));
    assert.deepEqual([all, bus, subway].map(({ connections }) => connections.length), [5, 5, 0]);
    assert.equal(seen.questions.length, 3);
  } finally {
    thread.reset();
  }
});

test('the thread says as well what missing the changes of a connection leaves (#470)', async () => {
  const timetable = load();
  const { thread, seen } = watched(() => timetable);
  try {
    const { from, to, change: least, pace, longest } = question(timetable, '08:00');
    const b = timetable.stopIndex.get('B');
    const change = (clock) => ({ from: b, off: b, since: at(clock) - 600, arrived: at(clock) - 240, dep: at(clock), arrival: at(clock) + 300 });
    const asked = { from, to, change: least, pace, longest, changes: [change('08:05'), change('21:55')] };
    assert.deepEqual((await thread.ask(asked, null)).missed, [null, { until: at('06:05') + 86400, arrival: at('06:10') + 86400 }]);
    // (kept as any answer is)
    await thread.ask(asked, null);
    await thread.ask({ ...asked, changes: [change('21:55')] }, null);
    assert.equal(seen.questions.length, 2);
  } finally {
    thread.reset();
  }
});

test('new live data reaches the thread once, before the first question that has it, and counts in the answer', async () => {
  const timetable = load();
  const { thread, seen } = watched(() => timetable);
  try {
    const snapshot = late(timetable, 4);
    const a = await thread.ask(question(timetable, '08:00'), snapshot);
    await thread.ask(question(timetable, '08:01'), snapshot);
    assert.equal(seen.realtime.length, 1);
    // (u480 leaves A at 08:04 and gets to C at 08:14)
    assert.equal(a.connections[0].departure, at('08:04'));
    assert.equal(a.connections[0].arrival, at('08:14'));
    const b = await thread.ask(question(timetable, '08:02'), null);
    assert.equal(seen.realtime.length, 2);
    assert.equal(seen.realtime[1], null);
    assert.equal(b.connections[0].departure, at('08:10'));
  } finally {
    thread.reset();
  }
});

// The first visitor after a pause asks before the server has the live data
// again, and once more as soon as it has: the answer without them is still
// kept then (#462).
test('an answer searched without live data is not given once there are some, and each says when those it counts are of', async () => {
  const timetable = load();
  const { thread, seen } = watched(() => timetable);
  try {
    const snapshot = Object.assign(late(timetable, 4), { timestamp: at('07:59') });
    const before = await thread.ask(question(timetable, '08:00'), null);
    assert.deepEqual([before.realtimeAt, before.connections[0].departure], [null, at('08:00')]);
    const after = await thread.ask(question(timetable, '08:00'), snapshot);
    assert.deepEqual([after.realtimeAt, after.connections[0].departure], [at('07:59'), at('08:04')]);
    assert.equal(seen.questions.length, 2);
    // (a newer fetch meanwhile: the answer kept, which says that it is of the one before)
    const again = await thread.ask(question(timetable, '08:00'), Object.assign(late(timetable, 5), { timestamp: at('08:00') }));
    assert.deepEqual([again.realtimeAt, seen.questions.length], [at('07:59'), 2]);
  } finally {
    thread.reset();
  }
});

test('at most 20 questions wait for the thread: one more is turned away at once, one already kept is still answered', async () => {
  const timetable = load();
  const { thread, seen } = watched(() => timetable);
  try {
    // (the first is searched at once, the 20 after it wait)
    const clocks = Array.from({ length: 22 }, (_, i) => `08:${String(i).padStart(2, '0')}`);
    const asked = clocks.slice(0, 21).map((clock) => thread.ask(question(timetable, clock), null));
    await assert.rejects(thread.ask(question(timetable, clocks[21]), null), /too many/);
    const again = thread.ask(question(timetable, clocks[0]), null);
    assert.equal(again, asked[0]);
    await Promise.all(asked);
    assert.equal(seen.questions.length, 21);
    // (once they are answered it is searched)
    const later = await thread.ask(question(timetable, clocks[21]), null);
    assert.equal(later.connections[0].departure, at('08:30'));
  } finally {
    thread.reset();
  }
});

test('reset() rejects the questions waiting; the next question starts another thread', async () => {
  const timetable = load();
  const { thread, seen } = watched(() => timetable);
  try {
    const first = thread.ask(question(timetable, '08:00'), null);
    const second = thread.ask(question(timetable, '09:00'), null);
    thread.reset();
    await assert.rejects(first);
    await assert.rejects(second);
    const third = await thread.ask(question(timetable, '10:00'), null);
    assert.equal(third.connections[0].departure, at('10:00'));
    assert.equal(seen.workers, 2);
  } finally {
    thread.reset();
  }
});

test('an answer for a timetable replaced meanwhile is not given; the next question is searched in the new one', async () => {
  let timetable = load();
  const { thread, seen } = watched(() => timetable);
  try {
    const q = question(timetable, '08:00');
    const asked = thread.ask(q, null);
    timetable = load();
    await assert.rejects(asked, /replaced/);
    const again = await thread.ask(q, null);
    assert.equal(again.timetable, timetable);
    assert.equal(seen.workers, 2);
    assert.equal(seen.questions.length, 2);
  } finally {
    thread.reset();
  }
});
