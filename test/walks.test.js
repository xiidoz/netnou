// The walks between stations (#449): how long each is on the footpaths, or
// reckoned from the straight line where there are none, and what is kept of
// them from one import to the next.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { writeDataset } from '../server/lib/dataset.js';
import { FOOT_KEYS, Footpaths, buildFootpaths, footWay } from '../server/lib/footpaths.js';
import { readPbfWays } from '../server/lib/osmpbf.js';
import { WalkWays, buildWalks } from '../server/lib/walks.js';
import { makePbf } from './helpers.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'netnou-walks-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
let made = 0;

const place = (north, east) => [49.45 + north / 111_320, 11.07 + east / (111_320 * Math.cos((49.45 * Math.PI) / 180))];

/** What of a timetable the walks are found from: stations { name: [metres north, metres east] } or { name: { platform: [north, east] } }, all of them called at but the `idle`. */
function stations(spots, idle = []) {
  const [names, lat, lon, parent] = [[], [], [], []];
  const add = (name, [north, east], of = -1) => {
    const [y, x] = place(north, east);
    names.push(name);
    lat.push(y);
    lon.push(x);
    parent.push(of);
    return names.length - 1;
  };
  for (const [name, spot] of Object.entries(spots)) {
    if (Array.isArray(spot)) add(name, spot);
    else {
      const station = add(name, Object.values(spot)[0]);
      for (const [platform, at] of Object.entries(spot)) add(`${name} ${platform}`, at, station);
    }
  }
  const called = names.map((_, i) => i).filter((i) => !idle.includes(names[i]) && !parent.includes(i));
  return { names, stops: { lat: Float64Array.from(lat), lon: Float64Array.from(lon), parent: Int32Array.from(parent) }, patterns: { stops: Int32Array.from(called), start: Int32Array.of(0, called.length) } };
}

/** The walks of a station by name: { other: metres }, in the order they are kept in. */
function of(data, walks, name) {
  const i = data.names.indexOf(name);
  const found = [];
  for (let w = walks.start[i]; w < walks.start[i + 1]; w++) found.push([data.names[walks.to[w]], walks.metres[w]]);
  return Object.fromEntries(found);
}

/** Footpaths from nodes { id: [north, east] } and ways [ids], kept in a file. */
function footpaths(nodes, ways) {
  const extract = path.join(dir, `extract-${++made}.osm.pbf`);
  fs.writeFileSync(extract, makePbf(Object.entries(nodes).map(([id, spot]) => [Number(id), ...place(...spot)]), ways.map((ids, i) => [i + 1, ids, { highway: 'footway' }])));
  const file = path.join(dir, `footpaths-${made}.bin`);
  writeDataset(file, { fetchedAt: `2026-12-${made}`, ...buildFootpaths([readPbfWays(extract, { keys: FOOT_KEYS, classify: footWay })], { least: 1 }) });
  return new Footpaths(file);
}

test('without footpaths a walk is the straight line between the nearest platforms, 30 % longer', () => {
  const data = stations({ A: [0, 0], B: { 1: [500, 0], 2: [300, 0] }, C: [0, 1000], D: [5000, 0], E: [100, 0] }, ['E']);
  const walks = buildWalks(data);
  assert.deepEqual(of(data, walks, 'A'), { B: 390, C: 1300 });
  assert.deepEqual(of(data, walks, 'B'), { A: 390, C: 1357 });
  assert.deepEqual(of(data, walks, 'C'), { A: 1300, B: 1357 });
  // (nothing calls at E, and D is too far)
  assert.deepEqual([of(data, walks, 'D'), of(data, walks, 'E')], [{}, {}]);
  // as long as asked for, and no longer
  assert.deepEqual(of(data, buildWalks(data, { longest: 1300 }), 'C'), { A: 1300 });
});

// A street from west to east and one 300 m north of it, joined 600 m west.
const HORSESHOE = [{ 1: [0, 0], 2: [0, -600], 3: [300, -600], 4: [300, 0], 5: [300, 900] }, [[1, 2, 3, 4], [4, 5]]];

test('on the footpaths a walk is as long as the way, nearest first, and there is none where the way is too long', () => {
  const paths = footpaths(...HORSESHOE);
  const data = stations({ South: [10, 0], North: { 1: [310, 0], 2: [290, 50] }, West: [-10, -500], East: [300, 890] });
  const walks = buildWalks(data, { footpaths: paths });
  assert.deepEqual(of(data, walks, 'South'), { West: 520, North: 1520, East: 2400 });
  assert.deepEqual(Object.keys(of(data, walks, 'South')), ['West', 'North', 'East']);
  assert.deepEqual(of(data, walks, 'North'), { East: 850, West: 1020, South: 1520 });
  assert.deepEqual(of(data, buildWalks(data, { footpaths: paths, longest: 1200 }), 'South'), { West: 520 });
});

test('a station with no footpath near it has its walks by the straight line, those with one theirs by the way', () => {
  const data = stations({ South: [10, 0], North: [310, 0], Field: [150, 200] });
  const walks = buildWalks(data, { footpaths: footpaths(...HORSESHOE) });
  assert.deepEqual(of(data, walks, 'South'), { Field: 317, North: 1520 });
  assert.deepEqual(of(data, walks, 'North'), { Field: 333, South: 1520 });
  assert.deepEqual(of(data, walks, 'Field'), { South: 317, North: 333 });
});

test('walks go across the borders of the squares the stations are taken by', () => {
  // a path of 60 km to the north-east with a station every 2 km, and one 500 m after each
  const nodes = Object.fromEntries(Array.from({ length: 61 }, (_, i) => [i + 1, [700 * i, 700 * i]]));
  const data = stations(Object.fromEntries(Array.from({ length: 21 }, (_, i) => [[`S${i}`, [1400 * i, 1400 * i]], [`T${i}`, [1400 * i + 350, 1400 * i + 350]]]).flat()));
  const walks = buildWalks(data, { footpaths: footpaths(nodes, [Object.keys(nodes).map(Number)]), longest: 600 });
  // (within a few metres: the plane the test draws on is true at its corner)
  for (let i = 0; i < 21; i++) {
    const [[name, metres], ...more] = Object.entries(of(data, walks, `S${i}`));
    assert.deepEqual([name, more], [`T${i}`, []]);
    assert.ok(Math.abs(metres - 495) < 3, `${name}: ${metres}`);
  }
});

test('walks are kept from one import to the next by the places of the platforms, and only those of new stations are looked for', () => {
  const paths = footpaths(...HORSESHOE);
  const file = path.join(dir, 'walks.bin');
  const about = { fetchedAt: '2026-12-23', scope: 'here' };
  const said = [];
  const build = (data, options = {}) => buildWalks(data, { footpaths: paths, kept: { file, ...about }, onProgress: (text) => said.push(text), ...options });
  const first = stations({ South: [10, 0], North: [310, 0], West: [-10, -500] });
  build(first);
  assert.match(said.at(-1), /3 stations/);

  // the same places in another order under other names, one gone and two new, one of them on the place of another
  const next = stations({ New: [310, 100], N: [310, 0], Twin: [310, 0], S: [10, 0] });
  const walks = build(next);
  assert.match(said.at(-1), /1 station.*3 kept/);
  const afresh = buildWalks(next, { footpaths: paths });
  for (const name of next.names) assert.deepEqual(of(next, walks, name), of(next, afresh, name), name);
  assert.deepEqual(of(next, walks, 'N'), { Twin: 0, New: 120, S: 1520 });

  // of another reading of OpenStreetMap, or another length: all of them anew
  said.length = 0;
  build(next, { kept: { file, ...about, fetchedAt: '2027-01-23' } });
  assert.match(said.at(-1), /4 stations/);
  build(next, { kept: { file, ...about, fetchedAt: '2027-01-23' }, longest: 1000 });
  assert.match(said.at(-1), /4 stations/);
  // … and a file that cannot be read
  fs.writeFileSync(file, 'nothing');
  assert.deepEqual(of(next, build(next), 'S'), of(next, afresh, 'S'));
});

test('the way of a walk for the map goes along the footpaths, from the platform where one is to the one where one gets on', () => {
  // (Hub has a platform at either end of the horseshoe's southern path)
  const data = stations({ Hub: { east: [10, 0], west: [-10, -600] }, North: [310, 0] });
  const [east, west, north] = ['Hub east', 'Hub west', 'North'].map((name) => data.names.indexOf(name));
  const paths = footpaths(...HORSESHOE);
  let asked = 0;
  const ways = new WalkWays({ way: (...args) => ((asked += 1), paths.way(...args)) }, data.stops);
  /** A way in metres north and east, to 10 m. */
  const drawn = (way) => way && Array.from({ length: way.length / 2 }, (_, i) => [(way[2 * i] - 49.45) * 111_320, (way[2 * i + 1] - 11.07) * 111_320 * Math.cos((49.45 * Math.PI) / 180)].map((metres) => Math.round(metres / 10) * 10 + 0));
  const all = drawn(ways.way([east], [north], 1520));
  assert.deepEqual([all[0], all.at(-1)], [[10, 0], [310, 0]]);
  assert.ok(all.some(([, x]) => x === -600), JSON.stringify(all));
  // from the other platform, half of it; from any of the two, that one
  const half = drawn(ways.way([west], [north], 1520));
  assert.deepEqual(half[0], [-10, -600]);
  assert.deepEqual(drawn(ways.way([east, west], [north], 1520)), half);
  // the way back is the same one
  assert.deepEqual(drawn(ways.way([north], [east], 1520)), all.toReversed());
  // (looked for once each: an open connection is asked for again and again)
  asked = 0;
  assert.deepEqual(drawn(ways.way([east], [north], 1520)), all);
  assert.equal(asked, 0);
  // in whole 1e-5 degrees, as every way for the map
  for (const degrees of ways.way([east], [north], 1520)) assert.equal(degrees, Math.round(degrees * 1e5) / 1e5);
});

test('a platform many kilometres from the others of its station does not count for its walks', () => {
  const paths = footpaths(...HORSESHOE);
  const boxes = [];
  const { around } = paths;
  paths.around = function (box) {
    boxes.push(box);
    return around.call(this, box);
  };
  // (the first of them, and one of three: the places of a feed may be wrong anywhere)
  const data = stations({ South: { off: [-5_000_000, 0], here: [10, 0], there: [10, 1] }, North: { 1: [310, 0], 2: [290, 50], off: [80_000, 0] }, West: [-10, -500], There: [80_100, 0] });
  const walks = buildWalks(data, { footpaths: paths });
  assert.deepEqual(of(data, walks, 'South'), { West: 520, North: 1520 });
  assert.deepEqual(of(data, walks, 'North'), { West: 1020, South: 1520 });
  assert.deepEqual(of(data, walks, 'There'), {});
  for (const [south, , north] of boxes) assert.ok(north - south < 0.1, `${south} to ${north}`);
});

test('the way of a walk is looked for no further than it can be, going by how long the walk is', () => {
  const data = stations({ South: [10, 0], North: [310, 0] });
  const limits = [];
  const ways = new WalkWays({ way: (from, to, limit) => (limits.push(limit), null) }, data.stops);
  ways.way([0], [1], 600);
  // (a little further than it is long: the walk may be from another platform of the stop)
  assert.ok(limits[0] >= 700 && limits[0] <= 1000, String(limits[0]));
});

test('there is no way to draw where the footpaths have none, are not kept, or cannot be read', () => {
  const data = stations({ South: [10, 0], North: [310, 0], Field: [150, 200] });
  assert.equal(new WalkWays(footpaths(...HORSESHOE), data.stops).way([0], [2], 1500), null);
  assert.equal(new WalkWays(new Footpaths(path.join(dir, 'none.bin')), data.stops).way([0], [1], 1500), null);
  // (a file cut short, or damaged in the middle)
  const damaged = footpaths(...HORSESHOE);
  const whole = fs.readFileSync(damaged.file);
  fs.writeFileSync(damaged.file, whole.subarray(0, whole.length - 128));
  assert.equal(new WalkWays(damaged, data.stops).way([0], [1], 1500), null);
  assert.equal(new WalkWays({ way: () => { throw new Error('dataset: unexpected end of file'); } }, data.stops).way([0], [1], 1500), null);
});
