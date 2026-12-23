// The dataset as a file, and the lists in it of which every different one is
// stored once.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { Area } from '../server/lib/area.js';
import { ColumnFile, SharedLists, Texts, byteOrder, datasetFrom, loadDataset, readDataset, readDatasetHead, writeDataset } from '../server/lib/dataset.js';
import { buildDataset, packDataset } from '../server/lib/importer.js';
import { Timetable } from '../server/lib/timetable.js';
import { makeZip } from './helpers.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'netnou-dataset-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('a dataset is read as it was written: columns, texts, long lists and what is small', () => {
  const names = Array.from({ length: 200 }, (_, i) => (i % 7 ? `Haltestelle ${i}, Süd` : ''));
  const data = {
    version: 6,
    area: null,
    source: { etag: '"v1"', osm: null },
    numbers: Int32Array.from([3, -1, 2 ** 31 - 1]),
    positions: Float64Array.from([49.45, 11.0767, -0.5]),
    marks: Uint8Array.from([1, 0, 255]),
    none: new Int32Array(0),
    ids: Texts.from(['T1', 'Zug 😀', '', 'Ölberg']),
    names,
    few: ['a', 'b'],
    withBreak: Array.from({ length: 100 }, (_, i) => `two\nlines ${i}`),
    nested: { services: [[0, 1], []], segments: null },
  };
  const file = path.join(dir, 'round.bin');
  writeDataset(file, data);
  const read = readDataset(file);

  assert.deepEqual(read.numbers, data.numbers);
  assert.ok(read.numbers instanceof Int32Array && read.positions instanceof Float64Array && read.marks instanceof Uint8Array);
  assert.deepEqual(read.positions, data.positions);
  assert.deepEqual(read.marks, data.marks);
  assert.equal(read.none.length, 0);
  assert.deepEqual([...read.ids], ['T1', 'Zug 😀', '', 'Ölberg']);
  assert.equal(read.ids.get(3), 'Ölberg');
  assert.deepEqual(read.names, names);
  assert.deepEqual(read.few, ['a', 'b']);
  assert.deepEqual(read.withBreak, data.withBreak);
  assert.deepEqual([read.version, read.area, read.source, read.nested], [6, null, data.source, data.nested]);
  // nothing is left of the writing but the file
  assert.deepEqual(fs.readdirSync(dir), ['round.bin']);

  // Of the long lists of texts only those that are named, where not all are
  // wanted: the others are null. What is in the head of the file is there
  // all the same: a short list, and one whose texts have line breaks.
  const none = datasetFrom(loadDataset(file), { lists: [] });
  assert.deepEqual([none.names, none.withBreak, none.few], [null, data.withBreak, ['a', 'b']]);
  assert.deepEqual([[...none.ids], [...none.numbers]], [[...data.ids], [...data.numbers]]);
  assert.deepEqual(datasetFrom(loadDataset(file), { lists: ['names'] }).names, names);

  // what is no dataset, or only the beginning of one, is refused
  fs.writeFileSync(path.join(dir, 'other.bin'), 'something else entirely, and long enough to hold a head');
  assert.throws(() => readDataset(path.join(dir, 'other.bin')), /not a dataset/);
  fs.writeFileSync(path.join(dir, 'cut.bin'), fs.readFileSync(file).subarray(0, fs.statSync(file).size - 40));
  assert.throws(() => readDataset(path.join(dir, 'cut.bin')), /cut short/);
  fs.rmSync(path.join(dir, 'other.bin'));
  fs.rmSync(path.join(dir, 'cut.bin'));
});

test('what is small in a dataset is read without its columns', () => {
  const file = path.join(dir, 'head.bin');
  const names = Array.from({ length: 100 }, (_, i) => `Haltestelle ${i}`);
  writeDataset(file, { version: 3, fetchedAt: '2026-10-14T00:00:00.000Z', sources: ['a', 'b'], nets: { road: { lat: Int32Array.of(1, 2), f: Uint16Array.of(100, 130) } }, ids: Texts.from(['T1']), names });
  assert.deepEqual(readDatasetHead(file), { version: 3, fetchedAt: '2026-10-14T00:00:00.000Z', sources: ['a', 'b'], nets: { road: { lat: null, f: null } }, ids: null, names: null });
  // and the whole of it with them, a column of 16 bits among them
  assert.deepEqual(readDataset(file).nets.road.f, Uint16Array.of(100, 130));
  // … nor does a file count that was cut short, as by a computer that went out while it was written
  const whole = fs.readFileSync(file);
  fs.writeFileSync(file, whole.subarray(0, whole.length - 128));
  assert.throws(() => readDatasetHead(file), /unexpected end of file/);
  assert.throws(() => new ColumnFile(file), /unexpected end of file/);
  fs.writeFileSync(file, 'no dataset');
  assert.throws(() => readDatasetHead(file), /not a dataset/);
});

test('parts of the columns of a stored file are read without the rest of it, also once another file has its name', (t) => {
  const file = path.join(dir, 'parts.bin');
  const write = (first) => writeDataset(file, { version: 3, area: 'x', nested: { steps: Int16Array.from([-1, 2, -3, 4, 5]) }, far: Int32Array.from([first, 20, 30, 40]), none: new Int32Array(0) });
  write(10);
  const open = new ColumnFile(file);
  t.after(() => open.close());
  assert.deepEqual([open.data.version, open.data.area, open.data.far.count], [3, 'x', 4]);
  assert.deepEqual(open.read(open.data.far, 1, 3), Int32Array.from([20, 30]));
  assert.deepEqual(open.read(open.data.nested.steps, 2), Int16Array.from([-3, 4, 5]));
  assert.deepEqual(open.read(open.data.nested.steps), Int16Array.from([-1, 2, -3, 4, 5]));
  assert.equal(open.read(open.data.none).length, 0);
  assert.throws(() => open.read({ type: 'Int32Array', offset: 0, count: 1e6 }), /unexpected end of file/);
  assert.throws(() => new ColumnFile(import.meta.filename), /not a dataset/);
  // (as an import does while the server reads the one before; Windows lets no open file be replaced)
  if (process.platform === 'win32') return;
  write(11);
  assert.deepEqual(open.read(open.data.far, 0, 2), Int32Array.from([10, 20]));
});

test('a dataset is loaded into memory that threads share, and each lays its own over it', async () => {
  const file = path.join(dir, 'shared.bin');
  writeDataset(file, { version: 7, counts: Int32Array.from([1, 2, 3]), ids: Texts.from(['A', 'Ölberg']), names: Array.from({ length: 80 }, (_, i) => `Halt ${i}`) });
  const shared = loadDataset(file);
  assert.ok(shared instanceof SharedArrayBuffer);
  const mine = datasetFrom(shared);
  assert.deepEqual([[...mine.counts], [...mine.ids], mine.names.length], [[1, 2, 3], ['A', 'Ölberg'], 80]);
  assert.equal(mine.counts.buffer, shared);
  // Another thread reads the same and writes into it: this one sees that, for
  // there is one memory and no copy of it. It does without the list of names.
  const worker = new Worker(`
    const { parentPort, workerData } = require('node:worker_threads');
    import(workerData.module).then(({ datasetFrom }) => {
      const theirs = datasetFrom(workerData.shared, { lists: [] });
      const seen = { counts: [...theirs.counts], ids: [...theirs.ids], names: theirs.names };
      theirs.counts[1] = 20;
      parentPort.postMessage(seen);
    });`, { eval: true, workerData: { shared, module: new URL('../server/lib/dataset.js', import.meta.url).href } });
  const seen = await new Promise((resolve, reject) => worker.once('message', resolve).once('error', reject));
  assert.deepEqual(seen, { counts: [1, 2, 3], ids: ['A', 'Ölberg'], names: null });
  assert.deepEqual([...mine.counts], [1, 20, 3]);
  await worker.terminate();
  // (read the plain way, a dataset is this thread's alone)
  assert.ok(!(readDataset(file).counts.buffer instanceof SharedArrayBuffer));
  fs.rmSync(file);
});

test('whether a text is a given one is told without making a string of it', () => {
  const texts = Texts.from(['de:09564:704', 'Ölberg', '', 'Zug 😀', 'é']);
  for (const [i, text] of ['de:09564:704', 'Ölberg', '', 'Zug 😀', 'é'].entries()) assert.ok(texts.is(i, text), text);
  assert.ok(!texts.is(0, 'de:09564:705'));
  assert.ok(!texts.is(0, 'de:09564:70'));
  assert.ok(!texts.is(0, ''));
  assert.ok(!texts.is(2, 'x'));
  assert.ok(!texts.is(1, 'Olberg'));
  // as many characters as the other has bytes, and the same ones byte for byte: still another text
  assert.ok(!texts.is(4, 'Ã©'));
  assert.ok(!texts.is(1, 'Ã\u0096lberg'));
});

test('a text is found among texts in the order of their bytes', () => {
  // (the last two are where plain "<" and the bytes disagree)
  const ids = ['10', '9', 'Zug', 'a', 'ä', 'Ölberg', '', '😀', ''].sort(byteOrder);
  assert.deepEqual(ids, ['', '10', '9', 'Zug', 'a', 'Ölberg', 'ä', '', '😀']);
  const texts = Texts.from(ids);
  ids.forEach((id, i) => assert.equal(texts.indexOf(id), i, id));
  for (const missing of ['1', '99', 'b', 'Zug ', '😁']) assert.equal(texts.indexOf(missing), -1, missing);
  assert.equal(Texts.from([]).indexOf('a'), -1);
});

test('a list is stored once, and two lists with the same hash stay two', () => {
  for (const options of [{}, { hash: () => 7 }, { hash: (numbers) => numbers[0] }]) {
    const lists = new SharedLists(options);
    const scratch = Int32Array.from([1, 2, 3, 99]);
    const a = lists.add(scratch, 3);
    const b = lists.add([1, 2, 4], 3);
    const c = lists.add([1, 2], 2);
    const empty = lists.add([], 0);
    assert.deepEqual([lists.add([1, 2, 3], 3), lists.add([1, 2, 4], 3), lists.add(scratch, 2), lists.add([], 0)], [a, b, c, empty]);
    assert.equal(new Set([a, b, c, empty]).size, 4);
    const { start, values } = lists.done();
    const list = (i) => [...values.subarray(start[i], start[i + 1])];
    assert.deepEqual([list(a), list(b), list(c), list(empty)], [[1, 2, 3], [1, 2, 4], [1, 2], []]);
    assert.equal(start.length, 5);
  }
});

// Three trips of one line: two run the same way with the same running times
// an hour apart, the third takes longer.
const PLAIN = {
  stops: { id: ['A', 'B', 'C'], name: ['Alpha', 'Beta', 'Gamma'], lat: [49.4, 49.5, 49.6], lon: [11, 11, 11.1], parent: [-1, -1, -1], platform: ['', '', ''], region: [1, 1, 1] },
  routes: { id: ['R'], short: ['1'], long: [''], type: [3], color: [''], text: [''], agency: ['Testbetrieb'] },
  headsigns: ['Gamma'],
  dates: ['20261003'],
  services: [[0]],
  trips: {
    id: ['late', 'early', 'slow'],
    route: [0, 0, 0],
    service: [0, 0, 0],
    headsign: [0, 0, 0],
    stops: [[0, 1, 2], [0, 1, 2], [0, 1, 2]],
    arr: [[39600, 40200, 40800], [36000, 36600, 37200], [43200, 44000, 45000]],
    dep: [[39600, 40320, 40800], [36000, 36720, 37200], [43200, 44100, 45000]],
    seq: [null, null, [1, 5, 9]],
  },
};

test('trips that run the same way share their stop sequence, and those with the same running times these', () => {
  const data = packDataset(PLAIN);
  assert.equal(data.patterns.start.length - 1, 1);
  assert.equal(data.profiles.start.length - 1, 2);
  assert.deepEqual([...data.trips.pattern], [0, 0, 0]);
  assert.equal(data.trips.profile[0], data.trips.profile[1]);
  assert.notEqual(data.trips.profile[0], data.trips.profile[2]);
  assert.deepEqual([...data.trips.start], [39600, 36000, 43200]);
  // the trips stay in the order they were given in, and are found by their ids
  assert.deepEqual([...data.trips.id], ['late', 'early', 'slow']);
  assert.deepEqual([...data.trips.byId], [1, 0, 2]);

  const timetable = new Timetable(data);
  for (const [t, id] of PLAIN.trips.id.entries()) {
    assert.equal(timetable.tripIndex.get(id), t);
    assert.deepEqual([...timetable.stopsOf(t)], PLAIN.trips.stops[t]);
    assert.deepEqual([0, 1, 2].map((p) => timetable.schedArr(t, p)), PLAIN.trips.arr[t]);
    assert.deepEqual([0, 1, 2].map((p) => timetable.schedDep(t, p)), PLAIN.trips.dep[t]);
  }
  assert.deepEqual([0, 1, 2].map((p) => timetable.seq(2, p)), [1, 5, 9]);
  assert.deepEqual([0, 1, 2].map((p) => timetable.seq(0, p)), [0, 1, 2]);
  assert.equal(timetable.tripIndex.get('missing'), undefined);
  assert.equal(timetable.tripIndex.get(undefined), undefined);
  assert.ok(timetable.tripIndex.has('slow') && !timetable.tripIndex.has(''));
});

test('the headsigns of a trip whose headsign changes on the way are a list, each different one stored once', () => {
  const headsigns = ['Gamma', 'Gamma über Beta', 'Fahrt endet hier'];
  const data = packDataset({ ...PLAIN, headsigns, trips: { ...PLAIN.trips, headsign: [[1, 0, 2], [1, 0, 2], [0, 0, 0]] } });
  // the same at every stop is no list
  assert.deepEqual([...data.trips.headsign], [-2, -2, 0]);
  assert.deepEqual([...data.signLists.start], [0, 3]);
  const timetable = new Timetable(data);
  // (the last stop has that of the one before: nothing leaves there)
  assert.deepEqual([0, 1, 2].map((p) => timetable.headsignAt(0, p)), ['Gamma über Beta', 'Gamma', 'Gamma']);
  assert.equal(timetable.headsign(1), 'Gamma über Beta');
  assert.deepEqual([0, 1, 2].map((p) => timetable.headsignAt(2, p)), ['Gamma', 'Gamma', 'Gamma']);
  // none at all: the trip goes to its last stop
  const none = new Timetable(packDataset({ ...PLAIN, trips: { ...PLAIN.trips, headsign: [-1, -1, -1] } }));
  assert.deepEqual([0, 1, 2].map((p) => none.headsignAt(0, p)), ['Gamma', 'Gamma', 'Gamma']);
  // another at the last stop alone is no list either
  const last = packDataset({ ...PLAIN, headsigns, trips: { ...PLAIN.trips, headsign: [[0, 0, 2], [-1, -1, 0], [1, 0, 2]] } });
  assert.deepEqual([...last.trips.headsign], [0, -1, -2]);
  assert.deepEqual([...last.signLists.start], [0, 3]);
});

test('with every hash the same the trips are still what they were', () => {
  const data = packDataset({ ...PLAIN, trips: { ...PLAIN.trips, stops: [[0, 1, 2], [0, 2, 1], [0, 1, 2]] } }, { hash: () => 1 });
  assert.equal(data.patterns.start.length - 1, 2);
  assert.equal(data.profiles.start.length - 1, 2);
  const timetable = new Timetable(data);
  assert.deepEqual([0, 1, 2].map((t) => [...timetable.stopsOf(t)]), [[0, 1, 2], [0, 2, 1], [0, 1, 2]]);
  assert.deepEqual([0, 1, 2].map((t) => timetable.schedDep(t, 1)), [40320, 36720, 44100]);
});

// Trips one vehicle runs in a row share a block_id (#429): the search rides on
// from one to the next without a change.
test('the trips of one block_id have the same block, a trip without one -1; written and read again', async () => {
  const feed = (blocks) => ({
    'agency.txt': 'agency_id,agency_name,agency_url,agency_timezone\n1,Teststadtwerke,https://example.org,Europe/Berlin\n',
    'stops.txt': 'stop_id,stop_name,stop_lat,stop_lon\nA,Anger,49.40,11.00\nB,Bahnhof,49.42,11.00\n',
    'routes.txt': 'route_id,agency_id,route_short_name,route_type\nB9,1,9,3\n',
    'trips.txt': blocks
      ? 'route_id,service_id,trip_id,block_id\nB9,WD,a,X\nB9,WD,b,X\nB9,WD,c,Y\nB9,WD,d,\n'
      : 'route_id,service_id,trip_id\nB9,WD,a\nB9,WD,b\nB9,WD,c\nB9,WD,d\n',
    'calendar.txt': 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nWD,1,1,1,1,1,0,0,20261116,20261204\n',
    'stop_times.txt': ['trip_id,arrival_time,departure_time,stop_id,stop_sequence',
      'a,08:00:00,08:00:00,A,0', 'a,08:10:00,08:10:00,B,1', 'b,08:15:00,08:15:00,B,0', 'b,08:25:00,08:25:00,A,1',
      'c,09:00:00,09:00:00,A,0', 'c,09:10:00,09:10:00,B,1', 'd,10:00:00,10:00:00,A,0', 'd,10:10:00,10:10:00,B,1'].join('\n'),
  });
  const blocksOf = async (blocks) => {
    const zipPath = path.join(dir, `blocks-${blocks}.zip`);
    fs.writeFileSync(zipPath, makeZip(feed(blocks)));
    const file = path.join(dir, `blocks-${blocks}.bin`);
    writeDataset(file, await buildDataset({ zipPath, area: Area.fromBbox([49.3, 10.8, 49.7, 11.3]) }));
    const timetable = new Timetable(readDataset(file));
    return Object.fromEntries(['a', 'b', 'c', 'd'].map((id) => [id, timetable.tripBlock[timetable.tripIndex.get(id)]]));
  };
  const block = await blocksOf(true);
  assert.ok(block.a >= 0);
  assert.equal(block.b, block.a);
  assert.ok(block.c >= 0 && block.c !== block.a);
  assert.equal(block.d, -1);
  assert.deepEqual(Object.values(await blocksOf(false)), [-1, -1, -1, -1]);
});
