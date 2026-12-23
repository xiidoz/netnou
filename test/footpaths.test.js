// The footpaths of OpenStreetMap (#449): which ways one can walk on, the
// network of them as it is kept, and the shortest ways on it.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { writeDataset } from '../server/lib/dataset.js';
import { FOOT_KEYS, Footpaths, buildFootpaths, footWay } from '../server/lib/footpaths.js';
import { readPbfWays } from '../server/lib/osmpbf.js';
import { makePbf } from './helpers.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'netnou-foot-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
let made = 0;

/** A place some metres north and east of 49.45, 11.07. */
const place = (north, east) => [49.45 + north / 111_320, 11.07 + east / (111_320 * Math.cos((49.45 * Math.PI) / 180))];
const at = (north, east) => {
  const [lat, lon] = place(north, east);
  return { lat, lon };
};

/** An extract with these nodes { id: [metres north, metres east] } and ways [[ids], tags]. */
function extract(nodes, ways, { firstWay = 1, keepNode } = {}) {
  const file = path.join(dir, `extract-${++made}.osm.pbf`);
  fs.writeFileSync(file, makePbf(Object.entries(nodes).map(([id, spot]) => [Number(id), ...place(...spot)]).sort((a, b) => a[0] - b[0]), ways.map(([ids, tags], i) => [firstWay + i, ids, tags])));
  return readPbfWays(file, { keys: FOOT_KEYS, classify: footWay, keepNode });
}

/** The footpaths of extracts as they are kept, of parts of any size unless said otherwise. */
function kept(readings, { least = 1 } = {}) {
  const file = path.join(dir, `footpaths-${++made}.bin`);
  writeDataset(file, { fetchedAt: `reading ${made}`, ...buildFootpaths(readings, { least }) });
  return new Footpaths(file);
}

/** The way from one place to another, as { metres, way: the points in metres north and east }, or null. */
function walk(footpaths, from, to, limit = 3000) {
  const way = footpaths.way([at(...from)], [at(...to)], limit);
  if (!way) return null;
  const points = [];
  const [lat0, lon0] = place(0, 0);
  for (let i = 0; i < way.points.length; i += 2) points.push([(way.points[i] - lat0) * 111_320, (way.points[i + 1] - lon0) * 111_320 * Math.cos((lat0 * Math.PI) / 180)].map((metres) => Math.round(metres) + 0)); // (no -0)
  return { metres: Math.round(way.metres), points };
}

const near = (actual, expected, by = 2) => assert.ok(Math.abs(actual - expected) <= by, `${actual}, not ${expected}`);

test('one walks on footpaths, squares, steps, platforms and streets, and not where OpenStreetMap says that one must not', () => {
  const yes = [
    { highway: 'footway' }, { highway: 'path' }, { highway: 'steps' }, { highway: 'pedestrian', area: 'yes' }, { highway: 'residential' }, { highway: 'primary_link' }, { highway: 'service', access: 'customers' },
    { railway: 'platform' }, { public_transport: 'platform' }, { railway: 'platform', access: 'private', foot: 'yes' }, { highway: 'corridor' },
    { highway: 'service', access: 'private', foot: 'permissive' },
    { highway: 'cycleway', foot: 'designated' }, { highway: 'cycleway', segregated: 'yes' },
    { highway: 'tertiary', foot: 'use_sidepath' }, // (its pavement is a way of its own beside it, which often ends where no other way begins)
    { highway: 'trunk', sidewalk: 'right' }, { highway: 'trunk', foot: 'yes' }, { highway: 'primary', motorroad: 'yes', foot: 'designated' },
  ];
  const no = [
    { highway: 'motorway' }, { highway: 'busway' }, { highway: 'construction' }, { highway: 'proposed' }, { railway: 'rail' }, { public_transport: 'station' }, {},
    { highway: 'footway', access: 'private' }, { highway: 'service', access: 'no' }, { highway: 'footway', foot: 'no' },
    { highway: 'footway', foot: 'private' }, { highway: 'footway', access: 'yes', foot: 'private' }, { railway: 'platform', foot: 'no' }, { highway: 'track', access: 'military' }, { highway: 'service', access: 'emergency' },
    { highway: 'trunk', foot: 'use_sidepath' }, { highway: 'service', access: 'private', foot: 'use_sidepath' },
    { highway: 'primary', motorroad: 'yes' }, { highway: 'trunk' }, { highway: 'trunk', sidewalk: 'no' }, { highway: 'cycleway' }, { railway: 'platform', access: 'private' },
  ];
  for (const tags of yes) assert.ok(footWay(tags), JSON.stringify(tags));
  for (const tags of no) assert.equal(footWay(tags), null, JSON.stringify(tags));
});

// Two streets from north to south, 400 m apart, with a canal between them: a bridge in the north, and one in the
// south that is closed.
//
//   1 ---- 10 ---- 11 ---- 2     1000 m north
//   |                      |
//   3                      4        0
//   |                      |
//   5 ---- 12 ---- 13 ---- 6      -200 m (private)
const CANAL = {
  nodes: { 1: [1000, 0], 2: [1000, 400], 3: [0, 0], 4: [0, 400], 5: [-200, 0], 6: [-200, 400], 10: [1000, 100], 11: [1050, 300], 12: [-200, 100], 13: [-200, 300] },
  ways: [[[1, 3, 5], { highway: 'residential' }], [[2, 4, 6], { highway: 'residential' }], [[1, 10, 11, 2], { highway: 'footway' }], [[5, 12, 13, 6], { highway: 'service', access: 'private' }]],
};
// (over the bridge: 100, 206 and 112 m)
const BRIDGE = 100 + Math.hypot(50, 200) + Math.hypot(50, 100);

test('the way on foot goes over the bridge that is open, from the nearest footpath to the nearest one, and has the points for a map', () => {
  const footpaths = kept([extract(CANAL.nodes, CANAL.ways)]);
  const over = walk(footpaths, [10, 20], [30, 390]);
  near(over.metres, 20 + 990 + BRIDGE + 970 + 10);
  assert.deepEqual(over.points, [[10, 20], [10, 0], [1000, 0], [1000, 100], [1050, 300], [1000, 400], [30, 400], [30, 390]]);
  // and back, the same way
  const back = walk(footpaths, [30, 390], [10, 20]);
  near(back.metres, over.metres, 1);
  assert.deepEqual(back.points, [...over.points].reverse());
  // along one street, past a node or not: no further than it is
  near(walk(footpaths, [100, 5], [-100, 5]).metres, 210);
  assert.deepEqual(walk(footpaths, [300, 5], [500, 5]).points, [[300, 5], [300, 0], [500, 0], [500, 5]]);
  // too far
  assert.equal(walk(footpaths, [10, 20], [30, 390], 2300), null);
});

test('a place more than 100 m from any footpath is on none; one nearer than the footpath is walked to straight', () => {
  const footpaths = kept([extract(CANAL.nodes, CANAL.ways)]);
  assert.equal(walk(footpaths, [0, 200], [0, 0]), null);
  assert.equal(walk(footpaths, [0, 0], [0, 200]), null);
  assert.ok(walk(footpaths, [0, 95], [0, 0]));
  // 60 m from the street both, and 30 m from each other
  const straight = walk(footpaths, [0, 60], [30, 60]);
  near(straight.metres, 30);
  assert.deepEqual(straight.points, [[0, 60], [30, 60]]);
  // … and not where the footpath is nearer than they are to each other
  near(walk(footpaths, [0, 30], [200, 30]).metres, 260);
  // of several places the two with the shortest way between them
  const way = footpaths.way([at(0, -50), at(400, 10)], [at(600, 10), at(900, 0)], 3000);
  near(way.metres, 220);
});

test('a place beside two footpaths about as near is on both, though they meet far away', () => {
  // two ways side by side, 4 m apart, that meet 900 m north; and one way there and back again
  const nodes = { 1: [0, 0], 2: [900, 0], 3: [900, 4], 4: [0, 4] };
  for (const ways of [[[1, 2], [2, 3, 4]], [[1, 2, 3, 4]]]) {
    const footpaths = kept([extract(nodes, ways.map((ids) => [ids, { highway: 'footway' }]))]);
    // (1.8 m from the one, 2.2 m from the other)
    const down = walk(footpaths, [100, 1.8], [10, 6]);
    near(down.metres, 94);
    assert.deepEqual(down.points, [[100, 2], [100, 4], [10, 4], [10, 6]]);
    const back = walk(footpaths, [10, 6], [100, 1.8]);
    near(back.metres, 94);
    assert.deepEqual(back.points, [...down.points].reverse());
    near(walk(footpaths, [100, 1.8], [10, -2]).metres, 94);
    // … and where the other is no longer as near, it is on the nearest alone
    near(walk(footpaths, [100, -1.4], [10, 6]).metres, 1 + 800 + 4 + 890 + 2, 3);
  }
});

test('of places far from each other only those that are within a walk of one of the others count, and the network around those', () => {
  const footpaths = kept([extract(CANAL.nodes, CANAL.ways)]);
  const asked = [];
  const { around } = footpaths;
  footpaths.around = function (box) {
    asked.push(box);
    return around.call(this, box);
  };
  // (a platform 70 km away, as a feed may have one by mistake)
  const way = footpaths.way([at(10, 20), at(70_000, 0)], [at(200, 10), at(-70_000, 0)], 3000);
  near(way.metres, 20 + 190 + 10);
  assert.ok(asked[0][2] - asked[0][0] < 0.05, asked[0].join(' '));
});

test('a part that hangs together with no other and is small is left out: a platform is walked to from the paths around it', () => {
  // (a platform of its own beside the street, 5 m from the place that is looked for)
  const reading = () => extract({ ...CANAL.nodes, 20: [100, 45], 21: [150, 45] }, [...CANAL.ways, [[20, 21], { railway: 'platform' }]]);
  assert.equal(walk(kept([reading()]), [120, 50], [500, 0]), null);
  near(walk(kept([reading()], { least: 5 }), [120, 50], [500, 0]).metres, 50 + 380);
});

test('the footpaths of two extracts are one network, and a way that both have counts once', () => {
  const west = extract(CANAL.nodes, CANAL.ways.slice(0, 1));
  const east = extract(CANAL.nodes, [CANAL.ways[1], CANAL.ways[2]], { firstWay: 2 });
  near(walk(kept([west, east]), [10, 20], [30, 390]).metres, 20 + 990 + BRIDGE + 970 + 10);
  const both = extract(CANAL.nodes, CANAL.ways);
  const once = buildFootpaths([both], { least: 1 });
  const twice = buildFootpaths([extract(CANAL.nodes, CANAL.ways), extract(CANAL.nodes, CANAL.ways)], { least: 1 });
  assert.deepEqual(twice, once);
});

test('a way is cut where its nodes are not kept', () => {
  const [north] = place(1020, 0);
  const cut = kept([extract(CANAL.nodes, CANAL.ways, { keepNode: (lat) => lat < north })]);
  assert.equal(walk(cut, [10, 20], [30, 390]), null);
  near(walk(cut, [10, 20], [1000, 90]).metres, 20 + 990 + 90);
});

test('a road through empty country: long links, and stops between its ends', () => {
  // 12 km to the east with a node every 1,500 m, across many tiles
  const nodes = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i + 1, [0, 1500 * i]]));
  const footpaths = kept([extract(nodes, [[Object.keys(nodes).map(Number), { highway: 'tertiary' }]])]);
  near(walk(footpaths, [5, 2000], [5, 4900], 3500).metres, 2910, 5);
  near(walk(footpaths, [5, 700], [5, 900], 3500).metres, 210);
  near(walk(footpaths, [5, 7400], [5, 7600], 3500).metres, 210);
});

test('a short walk finds the link it is on wherever that begins and ends', () => {
  // 12 km to the north-east with a node every 900 m: 150 m on it, from every 100 m
  const nodes = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [i + 1, [636 * i, 636 * i]]));
  const footpaths = kept([extract(nodes, [[Object.keys(nodes).map(Number), { highway: 'tertiary' }]])]);
  for (let i = 0; i < 110; i++) near(walk(footpaths, [70.7 * i, 70.7 * i], [70.7 * i + 106, 70.7 * i + 106], 200)?.metres ?? NaN, 150);
});

test('when the kept footpaths are replaced, ways are looked for on the new ones', () => {
  const file = path.join(dir, 'replaced.bin');
  const write = (fetchedAt, ways) => writeDataset(file, { fetchedAt, ...buildFootpaths([extract(CANAL.nodes, ways)], { least: 1 }) });
  write('2026-11-23', CANAL.ways);
  const footpaths = new Footpaths(file);
  assert.ok(walk(footpaths, [10, 20], [30, 390]));
  write('2026-12-23', CANAL.ways.slice(0, 2));
  assert.equal(walk(footpaths, [10, 20], [30, 390]), null);
  // … and there is none without them
  fs.rmSync(file);
  assert.equal(walk(footpaths, [10, 20], [500, 0]), null);
});
