// The footpaths of OpenStreetMap (#449): which ways one can walk on, the
// network of them as it is kept, and the shortest ways on it.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { FootpathsAround, WalksFrom } from '../public/footpaths.js';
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

// ---- as a page loads them, for the walk from where its visitor is ----

/** The footpaths within `radius` metres of a place, as the page has them once they are sent. */
const sent = (footpaths, [north, east], radius, { most, stops = [] } = {}) => {
  const middle = at(north, east);
  const units = (degrees, from) => Math.round((degrees - from) * 1e5);
  const list = stops.map((places) => places.flatMap((spot) => [units(at(...spot).lat, middle.lat), units(at(...spot).lon, middle.lon)]));
  return new FootpathsAround(JSON.parse(JSON.stringify({ at: [middle.lat, middle.lon], ...footpaths.within(middle, radius, most), stops: list })));
};
/** The walk from one place to another on them. */
const walked = (around, from, to, limit = 3000) => around.walks(at(...from), [at(...to)], limit)[0];

test('a page finds the same ways on the footpaths it is sent as the server does', () => {
  const footpaths = kept([extract(CANAL.nodes, CANAL.ways)]);
  const around = sent(footpaths, [400, 200], 2000);
  const over = walked(around, [10, 20], [30, 390]);
  near(over.metres, walk(footpaths, [10, 20], [30, 390]).metres, 3);
  // (from the place itself to the stop, over the bridge)
  assert.equal(over.path.length, 16);
  const [south, west] = place(10, 20);
  near((over.path[0] - south) * 111_320, 0, 1.2);
  near((over.path[1] - west) * 72_370, 0, 1.2);
  near((Math.max(...over.path.filter((_, i) => i % 2 === 0)) - place(1050, 0)[0]) * 111_320, 0, 1.2);
  // several stops at once, each with its own; and asked again from another place
  const all = around.walks(at(100, 5), [at(-100, 5), at(300, 5), at(30, 390)], 3000);
  all.forEach(({ metres }, i) => near(metres, [210, 210, 5 + 900 + BRIDGE + 970 + 10][i], 3));
  near(walked(around, [300, 5], [500, 5]).metres, 210);
});

test('a page knows where the footpaths it has say nothing: beside them, beyond them, and of a way that may lead around them', () => {
  const footpaths = kept([extract(CANAL.nodes, CANAL.ways)]);
  const all = sent(footpaths, [400, 200], 2000);
  // no footpath within 100 m of the visitor, or of the stop
  assert.equal(walked(all, [500, 200], [500, 5]), undefined);
  assert.equal(walked(all, [500, 5], [500, 200]), undefined);
  // too far, and surely so
  assert.equal(walked(all, [10, 20], [30, 390], 2300), null);
  // (the streets go on beyond the edge, and are there up to their next node)
  near(walked(sent(footpaths, [0, 200], 700), [10, 5], [-150, 5]).metres, 170, 3);
  // without the bridge: 700 m around the middle, of which the visitor is 200 m away and the stop 192 m. A way
  // outside of them is 1,008 m at the least
  const part = sent(footpaths, [0, 200], 700);
  assert.equal(walked(part, [10, 5], [30, 390], 900), null);
  const { least, ...rest } = walked(part, [10, 5], [30, 390]);
  near(least, 1400 - Math.hypot(10, 195) - Math.hypot(30, 190), 2);
  assert.deepEqual(rest, {});
  // (one that is outside of them)
  assert.equal(walked(part, [10, 5], [990, 5]), undefined);
  assert.equal(walked(part, [990, 5], [10, 5]), undefined);
  // none at all, as without OpenStreetMap
  assert.equal(walked(new FootpathsAround({ at: [49.45, 11.07], radius: 2000, nodes: [], links: { from: [], to: [], points: [] }, steps: [], stops: [] }), [0, 0], [30, 30]), undefined);
});

test('to a whole stop one walks to its nearest platform, to one of its platforms to that', () => {
  const footpaths = kept([extract(CANAL.nodes, CANAL.ways)]);
  // a stop in the middle of the water, with a platform on either side; and one whose only platform is 100 m from it
  const around = sent(footpaths, [400, 200], 2000, { stops: [[[300, 200], [300, 10], [300, 390]], [[600, 5], [500, 5]]] });
  const to = (north, east, whole) => around.walks(at(100, 0), [{ ...at(north, east), whole }], 3000)[0]?.metres;
  near(to(300, 200, true), 210, 3);
  assert.equal(to(300, 200, false), undefined);
  near(to(300, 390, false), 900 + BRIDGE + 700 + 10, 3);
  near(to(600, 5, true), 405, 3);
  // (one the footpaths come without counts as the place it is)
  near(to(700, 5, true), 605, 3);
  // (of two that are a metre from each other each has its own)
  const two = sent(footpaths, [400, 200], 2000, { stops: [[[300, 200], [300, 10]], [[301.2, 200], [500, 5]]] });
  assert.deepEqual([[300, 200], [301.2, 200]].map((spot) => Math.round(two.walks(at(100, 0), [{ ...at(...spot), whole: true }], 3000)[0].metres / 10)), [21, 41]);
});

test('where there are more footpaths than a page is to load, it gets those closer by, and is told how far they go', () => {
  const nodes = {}; // a street with a turning every 50 m
  const ways = [];
  for (let i = 0; i <= 40; i++) {
    nodes[2 * i + 1] = [50 * i, 0];
    nodes[2 * i + 2] = [50 * i, 20];
    ways.push([[2 * i + 1, 2 * i + 2], { highway: 'footway' }]);
  }
  ways.push([Object.keys(nodes).filter((id) => id % 2).map(Number), { highway: 'residential' }]);
  const footpaths = kept([extract(nodes, ways)]);
  assert.equal(footpaths.within(at(1000, 0), 1500).radius, 1500);
  const few = footpaths.within(at(1000, 0), 1500, 42);
  // (42 of them are within 549 m; of those on the footpaths up to 100 m further come along)
  near(few.radius, 449, 2);
  assert.ok(few.nodes.length / 2 <= 44, String(few.nodes.length / 2));
  assert.ok(walked(sent(footpaths, [1000, 0], 1500, { most: 42 }), [900, 5], [1200, 5]));
  // (at a pole, where no degree is as wide as a metre, none: not those of all other places)
  for (const lat of [90, -90, 89.99]) assert.equal(footpaths.around([lat - 0.01, 11, lat + 0.01, 11.1]).x.length, 0, String(lat));
  assert.equal(new Footpaths(path.join(dir, 'none.bin')).within(at(0, 0), 1000), null);
});

test('on a town of many ways the page and the server agree, and a page with a part of them never says that a walk is shorter than it is', () => {
  let seed = 7;
  const random = () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed / 2_147_483_647;
  };
  // 30 by 30 crossings about 90 m apart, a third of the streets between them missing, some with a bend
  const nodes = {};
  const ways = [];
  const id = (r, c) => 1 + r * 30 + c;
  for (let r = 0; r < 30; r++) for (let c = 0; c < 30; c++) nodes[id(r, c)] = [90 * r + 40 * random(), 90 * c + 40 * random()];
  let bend = 1000;
  for (let r = 0; r < 30; r++) {
    for (let c = 0; c < 30; c++) {
      for (const [r2, c2] of [[r + 1, c], [r, c + 1]]) {
        if (r2 > 29 || c2 > 29 || random() < 0.33) continue;
        const [from, to] = [nodes[id(r, c)], nodes[id(r2, c2)]];
        const bent = random() < 0.3;
        if (bent) nodes[++bend] = [(from[0] + to[0]) / 2 + 30 * random(), (from[1] + to[1]) / 2 + 30 * random()];
        ways.push([[id(r, c), ...(bent ? [bend] : []), id(r2, c2)], { highway: 'residential' }]);
      }
    }
  }
  const footpaths = kept([extract(nodes, ways)], { least: 20 });
  const [whole, part] = [3000, 800].map((radius) => sent(footpaths, [1350, 1350], radius));
  // (which footpath a place is on may be up to the last metre, and the page has the places to a metre)
  const said = { same: 0, tie: 0, part: 0, least: 0, none: 0, nothing: 0 };
  for (let i = 0; i < 150; i++) {
    const [from, to] = [0, 1].map(() => [1350 + 1300 * (random() - 0.5), 1350 + 1300 * (random() - 0.5)]);
    const truth = walk(footpaths, from, to, 1500);
    // (about as long as the longest: the places of the page, to a metre, may put it on the other side)
    if (truth?.metres > 1490) continue;
    const all = walked(whole, from, to, 1500);
    if (truth) {
      if (all && Math.abs(all.metres - truth.metres) <= 5) said.same++;
      else said.tie++;
    } else assert.ok(!all || all.metres > 1490, JSON.stringify([from, to, all]));
    const some = walked(part, from, to, 1500);
    if (some?.metres) {
      assert.ok(some.metres >= Math.min(all.metres, truth?.metres ?? Infinity) - 5, JSON.stringify([from, to, some.metres, truth?.metres]));
      said.part++;
    } else if (some?.least) {
      assert.ok(!truth || some.least <= truth.metres + 5);
      said.least++;
    } else if (some === null) {
      assert.equal(truth, null);
      said.none++;
    } else said.nothing++;
  }
  assert.ok(said.same > 80 && said.part > 60 && said.nothing > 5 && said.tie < 3, JSON.stringify(said));
});

/** The walks of a page that loads the footpaths of CANAL, with what it asked for and how often it was told of new ones. */
function page({ answer = null, waits = 5 } = {}) {
  const footpaths = kept([extract(CANAL.nodes, CANAL.ways)]);
  const seen = { asked: [], changes: 0, now: 0 };
  const walks = new WalksFrom({
    ask: async (query) => {
      seen.asked.push(query);
      if (answer) return answer(query, footpaths);
      const [lat, lon] = new URLSearchParams(query).get('at').split(',').map(Number);
      return { at: [lat, lon], ...footpaths.within({ lat, lon }, 2000), stops: [] };
    },
    changed: () => { seen.changes += 1; },
    waits,
    clock: () => seen.now,
  });
  return Object.assign(seen, { walks });
}

test('the page loads the footpaths around a stop by the square it is in and how far one walks, once, and none where it has them', async () => {
  const seen = page();
  const { walks } = seen;
  const [here, stop] = [at(10, 5), at(300, 5)];
  assert.equal(walks.to(here, [stop], 2000), null);
  // (asked for with every position that comes meanwhile)
  await Promise.all([walks.load(here, stop, 833), walks.load(at(12, 5), stop, 833)]);
  assert.deepEqual([seen.asked, seen.changes], [['at=49.45%2C11.07&reach=1000'], 1]);
  near(walks.to(here, [stop], 2000)(stop).metres, 300, 3);
  // another stop, or a longer walk, on footpaths that are there
  await walks.load(here, at(1000, 5), 833);
  await walks.load(here, stop, 1900);
  assert.equal(seen.asked.length, 1);
  // … and where these end before that, further ones
  await walks.load(here, stop, 2100);
  await walks.load(here, stop, 2100);
  assert.deepEqual(seen.asked.slice(1), ['at=49.45%2C11.07&reach=2500']);
  // (from far away there is nothing to say)
  assert.equal(walks.to(at(9000, 5), [stop], 2000), null);
});

test('the walks from a place are found once for the stops asked for, until one has gone some steps', async () => {
  const { walks } = page();
  const [stop, over] = [at(300, 5), at(30, 390)];
  await walks.load(at(10, 5), stop, 833);
  const found = walks.to(at(10, 5), [stop, { ...over, whole: true }], 3000);
  near(found(over, true).metres, 5 + 990 + BRIDGE + 970 + 10, 3);
  // (what was not asked for, or as another kind of stop, is not known)
  assert.equal(found(over), undefined);
  assert.equal(walks.to(at(14, 5), [stop, { ...over, whole: true }], 3000), found);
  near(walks.to(at(17, 5), [stop, { ...over, whole: true }], 3000)(stop).metres, 293, 2);
  assert.notEqual(walks.to(at(17, 5), [stop, { ...over, whole: true }], 3000), found);
  assert.notEqual(walks.to(at(13, 5), [stop], 3000), found);
  const on = walks.to(at(60, 5), [stop, { ...over, whole: true }], 3000);
  near(on(stop).metres, 250, 3);
});

test('a place that trembles between two footpaths that meet far away stays on the one it was on, until one has gone on (#449)', async () => {
  // two ways side by side, 12 m apart, that meet 900 m north
  const footpaths = kept([extract({ 1: [0, 0], 2: [900, 0], 3: [900, 12], 4: [0, 12], 5: [500, 0] }, [[[1, 5, 2, 3, 4], { highway: 'footway' }]])]);
  const { walks } = page({ answer: async () => ({ at: [49.45, 11.07], ...footpaths.within(at(0, 0), 2000), stops: [] }) });
  const [stop, other] = [at(10, -2), at(60, -2)];
  await walks.load(at(100, 2), stop, 833);
  const from = (north, east, accuracy, stops = [stop]) => { const place = { ...at(north, east), accuracy }; return Math.round(walks.to(place, stops, 3000)(stops[0]).metres / 10); };
  assert.equal(from(100, 2, 10), 9);
  assert.equal(from(101, 10, 10), 9);
  assert.equal(from(104, 11, 10), 9);
  // (also where other stops are asked for by then: from where they were)
  assert.equal(from(101, 10, 10, [other]), 4);
  assert.equal(from(100, 1, 10), 9);
  // as one goes along it is counted on
  assert.equal(from(130, 1, 10), 12);
  assert.equal(from(150, 2, 10), 14);
  // … and where one has gone over to the other way, or the phone knows it better, it is that one
  assert.equal(from(151, 11, 3), 166);
  assert.equal(from(150, 2, 10), 166);
  assert.equal(from(172, 2, 10), 17);
  // (a rough position holds it no longer than 50 m)
  assert.equal(from(195, 11, 90), 17);
  assert.equal(from(218, 11, 90), 17);
  assert.equal(from(226, 11, 90), 158);
});

test('footpaths that do not come hold nothing up, are not asked for again at once, and are taken in when they come late', async (t) => {
  const { mock: said } = t.mock.method(console, 'warn', () => {});
  let come;
  const late = page({ answer: (query, footpaths) => new Promise((done) => { come = () => done({ at: [49.45, 11.07], ...footpaths.within(at(0, 0), 2000), stops: [] }); }) });
  const [here, stop] = [at(10, 5), at(300, 5)];
  await late.walks.load(here, stop, 833);
  assert.deepEqual([late.changes, late.walks.to(here, [stop], 2000)], [0, null]);
  await late.walks.load(here, stop, 833);
  come();
  await new Promise((done) => setTimeout(done, 5));
  assert.deepEqual([late.asked.length, late.changes], [1, 1]);
  near(late.walks.to(here, [stop], 2000)(stop).metres, 300, 3);
  // failed: again after two minutes
  const failing = page({ answer: async () => { throw new Error('no connection'); } });
  await failing.walks.load(here, stop, 833);
  failing.now += 119_000;
  await failing.walks.load(here, stop, 833);
  assert.equal(failing.asked.length, 1);
  failing.now += 2000;
  await failing.walks.load(here, stop, 833);
  assert.deepEqual([failing.asked.length, failing.changes, said.callCount()], [2, 0, 2]);
  // none there: that is an answer
  const none = page({ answer: async () => ({ at: [49.45, 11.07], radius: 0, nodes: [], links: { from: [], to: [], points: [] }, steps: [], stops: [] }) });
  await none.walks.load(here, stop, 833);
  none.now += 1e9;
  await none.walks.load(here, stop, 833);
  assert.deepEqual([none.asked.length, none.changes, none.walks.to(here, [stop], 2000)], [1, 0, null]);
});

test('the page keeps the footpaths of the last few places, and of those that hold a place the ones that go furthest around it', async () => {
  // (one street of a kilometre to the north in each square)
  const { walks, asked } = page({ answer: async (query) => ({ at: new URLSearchParams(query).get('at').split(',').map(Number), radius: 2000, nodes: [-500, 0, 1000, 0], links: { from: [0], to: [1], points: [0] }, steps: [], stops: [] }) });
  await walks.load(at(10, 5), at(10, 5), 833);
  for (const north of [5000, 10_000, 15_000]) await walks.load(at(north, 5), at(north, 5), 833);
  assert.ok(walks.to(at(10, 5), [], 2000));
  await walks.load(at(20_000, 5), at(20_000, 5), 833);
  assert.equal(walks.to(at(10, 5), [], 2000), null);
  assert.equal(asked.length, 5);
  await walks.load(at(10, 5), at(10, 5), 833);
  assert.equal(asked.length, 6);
  // 1,100 m north the next square is asked for, whose street goes on where the other one ends: that is taken
  await walks.load(at(1300, 5), at(1100, 5), 833);
  assert.equal(asked.length, 7);
  near(walks.to(at(1500, 5), [at(1200, 5)], 2000)(at(1200, 5)).metres, 310, 3);
});
