// The ways of several connections on the map (public/strands.js, #438): where
// kinds of transport share their tracks or their street, side by side.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layOut, nearestWay, placeLabels, placeStopNames } from '../public/strands.js';

const ORDER = ['tram', 'subway', 'suburban', 'regional', 'bus'];
const [LAT, LON] = [49.45, 11.05];
const M = 40_075_016.686 / 360; // metres a degree of latitude has
/** A way through points given in metres east and north of one place, as the server has ways. */
const way = (mode, ...points) => ({ mode, path: points.flatMap(([east, north]) => [LAT + north / M, LON + east / (M * Math.cos((LAT * Math.PI) / 180))]) });
/** The strands at so many pixels a metre: lists of [x, y] in pixels, x to the east and y to the south. */
const at = (ways, scale) => {
  const laid = layOut(ways, ORDER);
  return ways.map((_, k) => {
    const flat = laid.strand(k, scale);
    return Array.from({ length: flat.length / 2 }, (__, i) => [flat[2 * i], flat[2 * i + 1]]);
  });
};
/** How far a point is from a line. */
const off = ([x, y], line) => Math.min(...line.slice(1).map(([bx, by], i) => {
  const [ax, ay] = line[i];
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + t * dx - x, ay + t * dy - y);
}));
/** How far apart two strands are, in the middle half of the first. */
const apart = (a, b) => a.slice(Math.floor(a.length / 4), Math.ceil((3 * a.length) / 4)).map((point) => off(point, b));
const near = (list, value, by = 0.6) => assert.ok(list.length && list.every((one) => Math.abs(one - value) <= by), `${list.map((one) => one.toFixed(1)).slice(0, 12)} not ${value}`);
/** The height of a strand at x: how far south. */
const heightAt = (line, x) => {
  const i = line.findIndex((point, k) => k > 0 && (line[k - 1][0] - x) * (point[0] - x) <= 0);
  const [a, b] = [line[i - 1], line[i]];
  return a[1] + ((x - a[0]) / (b[0] - a[0] || 1)) * (b[1] - a[1]);
};

const STREET = [[0, 0], [1000, 0], [2000, 300], [4000, 300]];

test('a way of its own is where its tracks are, and so are ways of one kind on the same tracks', () => {
  for (const ways of [[way('tram', ...STREET)], [way('tram', ...STREET), way('tram', ...STREET.slice(0, 3))], [way('tram', ...STREET), way('bus', [0, 3000], [4000, 3000])]]) {
    for (const scale of [0.05, 1]) {
      const [line] = at(ways, scale);
      // (from the first point to the last, and through those between)
      const [[x0, y0], [x1, y1]] = [line[0], line.at(-1)];
      near([x1 - x0], 4000 * scale, 4 * scale + 0.1);
      near([y1 - y0], -300 * scale, scale + 0.1);
      assert.ok(off([x0 + 1000 * scale, y0], line) < 1, `${ways.length} ${scale}`);
    }
  }
});

test('two kinds in one street are 5 px apart, close and from afar, on the same sides whichever comes first', () => {
  const [tram, bus] = [way('tram', ...STREET), way('bus', ...STREET)];
  for (const scale of [0.04, 0.08, 0.3, 1.3]) {
    const [t, b] = at([tram, bus], scale);
    near(apart(t, b), 5);
    const [b2, t2] = at([bus, tram], scale);
    for (const [one, other] of [[t, t2], [b, b2]]) near(apart(one, other), 0, 0.1);
    // (each half of it off the street, the tram north of the bus as one goes east)
    const middle = (t[0][0] + t.at(-1)[0]) / 2;
    assert.ok(heightAt(t, middle) < heightAt(b, middle), String(scale));
  }
});

test('read from afar the strands are further apart, by as much as they are wider', () => {
  const laid = layOut([way('tram', ...STREET), way('bus', ...STREET)], ORDER);
  const pairs = (flat) => Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i], flat[2 * i + 1]]);
  for (const size of [1, 1.6]) near(apart(pairs(laid.strand(0, 0.1, size)), pairs(laid.strand(1, 0.1, size))), 5 * size);
});

test('three kinds are side by side, the second in the middle, and one that leaves makes room for the others', () => {
  const straight = [[0, 0], [6000, 0]];
  const ways = [way('tram', ...straight), way('subway', ...straight), way('bus', [0, 0], [3000, 0], [3000, 3000])];
  const [t, s, b] = at(ways, 0.1);
  const y = s[0][1];
  const x = (metres) => t[0][0] + metres * 0.1;
  near([heightAt(t, x(1500)) - y, heightAt(s, x(1500)) - y, heightAt(b, x(1500)) - y].map((v, k) => v - [-5, 0, 5][k]), 0);
  near([heightAt(t, x(5000)) - heightAt(s, x(5000))], -5);
  near([heightAt(t, x(5000)) + heightAt(s, x(5000))].map((sum) => sum / 2 - y), 0);
});

test('the way back lies beside the other kind on the same side as the way there', () => {
  const back = STREET.toReversed();
  const [t, b, home] = at([way('tram', ...STREET), way('bus', ...STREET), way('bus', ...back)], 0.1);
  near(apart(t, b), 5);
  near(apart(home, b), 0, 1);
});

test('a way that only crosses another, or is near it for a moment, stays where it is', () => {
  const road = [[-2000, 0], [2000, 0]];
  for (const other of [[[0, -2000], [0, 2000]], [[-1000, -1000], [-60, -10], [60, 10], [1000, 1000]]]) {
    const [t, b] = at([way('tram', ...road), way('bus', ...other)], 0.1);
    near(t.map(([, y]) => y - t[0][1]), 0, 0.05);
    const alone = at([way('bus', ...other)], 0.1)[0];
    near([b.at(-1)[0] - b[0][0], b.at(-1)[1] - b[0][1]].map((v, k) => v - (alone.at(-1)[k] - alone[0][k])), 0, 0.05);
  }
});

test('tracks beside each other are two strands from afar and where they are close by', () => {
  const tracks = (y) => [[0, y], [5000, y]];
  const ways = [way('suburban', ...tracks(0)), way('regional', ...tracks(-40))];
  near(apart(...at(ways, 0.04)), 5);
  near(apart(...at(ways, 1)), 40, 1);
  // (and never closer than side by side in between, nor in leaps from one zoom to the next)
  let before = null;
  for (let scale = 0.04; scale < 1; scale *= 1.03) {
    const [distance] = apart(...at(ways, scale));
    assert.ok(distance > 4.4, `${distance} at ${scale}`);
    if (before !== null) assert.ok(Math.abs(distance - before) < 1.5, `${before} to ${distance} at ${scale}`);
    before = distance;
  }
});

test('tracks far apart are side by side from as far as they would lie on each other, and nowhere closer', () => {
  // (200 m apart: 4 px where all of a region is in view, 40 px in a town)
  const ways = [way('suburban', [0, 0], [9000, 0]), way('regional', [0, 0], [2000, 200], [7000, 200], [9000, 0])];
  near(apart(...at(ways, 0.02)), 5);
  near(apart(...at(ways, 0.2)), 40, 1);
});

test('where the sharing begins and ends, and at a short gap, a strand has no step', () => {
  // (the bus joins the street, leaves it for 200 m, far round a block, and goes on along it)
  const bus = [[0, 2000], [1000, 0], [2500, 0], [2520, 400], [2700, 400], [2720, 0], [4500, 0], [5000, -1500]];
  const [t] = at([way('tram', [0, 0], [6000, 0]), way('bus', ...bus)], 0.1);
  const heights = t.map(([, y]) => y - t[0][1]);
  heights.slice(1).forEach((y, i) => assert.ok(Math.abs(y - heights[i]) < 1, `${heights[i]} to ${y}`));
  assert.ok(Math.min(...heights) < -2.3, 'beside the bus');
  // (over the gap it stays beside where the bus was)
  const x0 = t[0][0];
  near([heightAt(t, x0 + 260) - t[0][1]], -2.5, 0.3);
  near([t.at(-1)[1] - t[0][1]], 0, 0.1);
});

test('the way a vehicle still has to come lies beside the ways one rides, and ends where that of its ride begins', () => {
  // (the S-Bahn is taken from halfway: until there it comes on the tracks of a train one rides all the way)
  const [there, on] = [STREET.slice(0, 3), STREET.slice(2)];
  const ridden = [way('regional', ...STREET), way('suburban', ...on)];
  const laid = layOut(ridden, ORDER, [way('suburban', ...there)]);
  const line = (k, scale) => { const flat = laid.strand(k, scale); return Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i], flat[2 * i + 1]]); };
  for (const scale of [0.05, 0.3, 1.3]) {
    const [train, ride, coming] = [0, 1, 2].map((k) => line(k, scale));
    near(apart(coming, train), 5);
    near([Math.hypot(coming.at(-1)[0] - ride[0][0], coming.at(-1)[1] - ride[0][1])], 0, 1.5);
  }
  // (two that come by the same street, in which nobody rides, lie beside each other as well)
  const two = layOut([way('regional', [2000, 300], [4000, 300])], ORDER, [way('tram', ...there), way('bus', ...there)]);
  const [tram, bus] = [1, 2].map((k) => { const flat = two.strand(k, 0.1); return Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i], flat[2 * i + 1]]); });
  near(apart(tram, bus), 5);
});

test('of a way that comes from far off only the last part, around the ways one rides, is laid out', () => {
  const ridden = [way('regional', [0, 0], [4000, 0])];
  // (it comes by here once on its way there, and again to where one gets on)
  const far = [[-200_000, 0], [-100_000, 0], [1000, 0], [1000, 50_000], [-1000, 50_000], [-1000, 0], [-1000, 0], [0, 0]];
  const laid = layOut(ridden, ORDER, [way('bus', ...far), way('bus', [0, 0])]);
  assert.deepEqual(laid.anchor.map((one, k) => Math.abs(one - layOut(ridden, ORDER).anchor[k]) < 1e-9), [true, true]);
  // (which of its points is the first there, and how far along the strand each is from that one on)
  const [{ first, lengths }, one] = laid.coming;
  assert.equal(first, 5);
  near(Array.from(lengths).map((length, i) => length - [0, 0, 1000][i]), 0, 1);
  assert.deepEqual([one.first, Array.from(one.lengths)], [0, [0]]);
  const { along } = laid.strand(1, 0.1);
  near([along[0], along.at(-1) - 1000], 0, 1);
  assert.deepEqual(layOut(ridden, ORDER).coming, []);
});

test('a list of many long ways is laid out in a moment', () => {
  const long = (mode, y) => way(mode, ...Array.from({ length: 6000 }, (_, i) => [i * 50, y + 200 * Math.sin(i / 18)]));
  const ways = Array.from({ length: 20 }, (_, k) => long(ORDER[k % 3 + 1], (k % 5) * 10));
  // (the time of the processor, which is the same while others are busy on the machine)
  const spent = (since) => Math.round((process.cpuUsage(since).user) / 1000);
  const start = process.cpuUsage();
  const laid = layOut(ways, ORDER);
  const ready = spent(start);
  const next = process.cpuUsage();
  for (let k = 0; k < ways.length; k++) laid.strand(k, 0.01);
  const drawn = spent(next);
  assert.ok(ready < 1000, `laid out in ${ready} ms`);
  assert.ok(drawn < 300, `strands in ${drawn} ms`);
});

test('ways of nothing, of one point, or of the same point twice do not matter', () => {
  const ways = [way('tram', [0, 0]), way('bus', [0, 0], [0, 0]), { mode: 'bus', path: [] }, way('ferry', [0, 0], [500, 0])];
  const laid = layOut(ways, ORDER);
  for (let k = 0; k < ways.length; k++) assert.ok([...laid.strand(k, 1)].every(Number.isFinite), String(k));
  assert.deepEqual([...layOut([], ORDER).anchor], [0, 0]);
});

const VIEW = { width: 1000, height: 600, covered: [], taken: [] };
const HERE = { x: 0, y: 0, turn: 0 };
const label = (key, ...lines) => ({ key, w: 40, h: 20, lines: lines.map((points, k) => ({ way: `${key}${k}`, points })) });
const placed = (labels, view = {}, at = HERE, before = undefined) => placeLabels(labels, at, { ...VIEW, ...view }, before);
const middles = (places) => Object.fromEntries([...places].map(([key, { x, y }]) => [key, [Math.round(x), Math.round(y)]]));
/** Whether two boxes [left, top, width, height] have a place in common. */
const meet = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
const boxOf = ({ x, y }) => [x - 20, y - 10, 40, 20];

test('the name of a line is on its way, in the middle of what is in sight of it', () => {
  const line = [100, 300, 900, 300];
  near(middles(placed([label('a', line)])).a.map((v, k) => v - [500, 300][k]), 0, 5);
  // (of a way that goes on out of sight, and under a card, of the part that is not)
  near(middles(placed([label('a', [-5000, 300, 900, 300])])).a.map((v, k) => v - [460, 300][k]), 0, 10);
  near(middles(placed([label('a', line)], { covered: [[0, 0, 400, 600]] })).a.map((v, k) => v - [660, 300][k]), 0, 12);
  // (where the line has two ways, of the longer one in sight; on the map as it is moved and turned)
  near(middles(placed([label('a', [0, 100, 80, 100], line)])).a.map((v, k) => v - [500, 300][k]), 0, 5);
  near(middles(placed([label('a', [0, 0, 0, 400])], {}, { x: 100, y: 200, turn: -Math.PI / 2 })).a.map((v, k) => v - [300, 200][k]), 0, 5);
});

test('the name of a line of the next connection is on the way that takes, also where another of the line is longer in sight', () => {
  const [short, long] = [[100, 100, 300, 100], [100, 300, 900, 300]];
  const both = (first, more = {}) => ({ ...label('a', long, short), lines: [{ way: 'long', points: long, first: first === 'long' }, { way: 'short', points: short, first: first === 'short' }], ...more });
  assert.deepEqual(['short', 'long', ''].map((first) => placed([both(first)]).get('a').way), ['short', 'long', 'long']);
  // (and on the other where there is no room on that)
  assert.equal(placed([both('short')], { covered: [[0, 0, 400, 200]] }).get('a').way, 'long');
  // (also once another way is that of the next one: not on the way of a later one)
  const before = placed([both('long')]);
  assert.equal(placed([both('short')], {}, HERE, before).get('a').way, 'short');
});

test('names are clear of each other, of what they must not cover, and of the edges; the first has the choice', () => {
  const line = [100, 300, 900, 300];
  const taken = [[480, 290, 40, 20]];
  const places = placed([label('a', line), label('b', line), label('c', line)], { taken });
  const boxes = [...[...places.values()].map(boxOf), ...taken];
  assert.equal(boxes.length, 4);
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.ok(!meet(a, b), `${a} ${b}`)));
  assert.ok(Math.abs(places.get('a').x - 500) < Math.abs(places.get('c').x - 500));
  for (const { x, y } of placed([label('a', [-100, 4, 2000, 4]), label('b', [3, -50, 3, 700])]).values()) assert.ok(x >= 20 && y >= 10, `${x} ${y}`);
});

test('names on one way are well apart where there is room, and closer only where there is not', () => {
  const gaps = (places) => {
    const at = [...places.values()].map(({ x }) => x).sort((a, b) => a - b);
    return at.slice(1).map((x, i) => x - at[i] - 40);
  };
  const names = ['a', 'b', 'c'];
  assert.ok(gaps(placed(names.map((key) => label(key, [100, 300, 900, 300])))).every((gap) => gap >= 40 && gap < 60));
  const close = gaps(placed(names.map((key) => label(key, [400, 300, 580, 300]))));
  assert.ok(close.length === 2 && close.every((gap) => gap >= 3), String(close));
});

test('a name stays at one place of its street while the map zooms, however its way is simplified there', () => {
  // (a street with a bend every 30 m, and another kind on half of it)
  const street = Array.from({ length: 200 }, (_, i) => [30 * i, i % 2 ? 9 : 0]);
  const laid = layOut([way('bus', ...street), way('tram', ...street.slice(0, 100))], ORDER);
  let before;
  // (how far east of the anchor, in metres)
  const zoomed = Array.from({ length: 60 }, (_, i) => 0.1 * 1.02 ** i).map((scale) => {
    before = placeLabels([{ key: 'a', w: 40, h: 20, lines: [{ way: 'a', points: laid.strand(0, scale) }] }], { x: 500, y: 300, turn: 0 }, VIEW, before);
    return { scale, east: (before.get('a').x - 500) / scale };
  });
  near(zoomed.map(({ scale, east }) => (east - zoomed[0].east) * scale), 0, 1.5);
});

test('a name that may be smaller is, where there is no other room for it on the way it is for, and grows again once there is', () => {
  const [short, long] = [[100, 100, 138, 100], [100, 300, 900, 300]];
  const one = (more = {}) => ({ ...label('a'), lines: [{ way: 'short', points: short, first: true }, { way: 'long', points: long, first: false }], ...more });
  // (rather than as large as ever on the way of a later connection)
  const [large, small] = [one(), one({ least: 0.8 })].map((a) => placed([a]).get('a'));
  assert.deepEqual([large.way, large.size, small.way, small.size], ['long', 1, 'short', 0.8]);
  assert.deepEqual([placed([{ ...label('a', long), least: 0.8 }]).get('a').size, [...placed([{ ...label('a', [100, 100, 120, 100]), least: 0.8 }])].length], [1, 0]);
  // (others are clear of it as large as it is; it stays at its place, and there it grows)
  const room = { taken: [[100, 80, 40, 9], [100, 111, 40, 9]] };
  const line = [0, 100, 400, 100];
  const tight = { ...room, covered: [[0, 0, 98, 600], [142, 0, 900, 600]] };
  const before = placed([{ ...label('a', line), least: 0.6 }], tight);
  assert.equal(before.get('a').size, 0.6);
  const same = placed([{ ...label('a', line), least: 0.6 }], tight, HERE, before);
  assert.deepEqual(same.get('a'), before.get('a'));
  const after = placed([{ ...label('a', line), least: 0.6 }], {}, HERE, before);
  assert.deepEqual([after.get('a').size, after.get('a').x], [1, before.get('a').x]);
});

test('there is no name where there is no room for it, or where the way is shorter than it is', () => {
  assert.deepEqual([...placed([label('a', [100, 100, 130, 100]), label('b', [2000, 0, 3000, 0]), label('c', []), label('d', [5, 5])])], []);
  assert.deepEqual([...placed([label('a', [100, 100, 300, 100])], { taken: [[90, 90, 220, 20]] })], []);
});

test('a name that comes does not take the place of one that has it, also where it is first in the list', () => {
  const line = [100, 300, 900, 300];
  const first = placed([label('b', line)]);
  const both = placed([label('a', line), label('b', line)], {}, HERE, first);
  assert.deepEqual(both.get('b'), first.get('b'));
  assert.ok(!meet(boxOf(both.get('a')), boxOf(both.get('b'))));
});

test('a name stays at its place on the way while that is free, and goes to another only once it is not', () => {
  const line = [0, 300, 4000, 300];
  const first = placed([label('a', line)]);
  // (the map moves by 200 px: the middle of what is in sight is elsewhere now)
  const moved = placed([label('a', line)], {}, { x: -200, y: 0, turn: 0 }, first);
  assert.equal(Math.round(moved.get('a').x), Math.round(first.get('a').x - 200));
  // (zoomed in twice as far around it, too)
  const zoomed = placed([label('a', line.map((v) => 2 * v))], {}, { x: -first.get('a').x, y: -300, turn: 0 }, first);
  near([zoomed.get('a').x - first.get('a').x], 0, 1);
  // (out of sight: in the middle again; and where another list has another way for the line)
  near([placed([label('a', line)], {}, { x: -1200, y: 0, turn: 0 }, first).get('a').x], 500, 10);
  const other = placed([{ ...label('a', line), lines: [{ way: 'other', points: [0, 100, 1000, 100] }] }], {}, HERE, first);
  near([other.get('a').x - 500, other.get('a').y - 100], 0, 10);
});

/** On which side of its stop a name goes, its stop in the middle of the map unless said otherwise. */
const CORNER = { x: 0, y: 0, turn: 0 };
const sideOf = (ways, { name = {}, before, ...view } = {}) => placeStopNames([{ key: 'a', x: 200, y: 200, w: 20, h: 16, width: 100, tall: 16, space: 8, must: true, ...name }], ways, view.at ?? CORNER, { width: 400, height: 400, covered: [], taken: [], ...view }, before).get('a')?.side ?? null;

test('the name of a stop goes to the side of it where the ways are not, on the right where they are nowhere', () => {
  assert.equal(sideOf([]), 'right');
  assert.equal(sideOf([[200, 200, 200, 400]]), 'right');
  // (a way to the east, one through it from west to east, and one from the south to the east)
  assert.equal(sideOf([[200, 200, 400, 200]]), 'left');
  assert.equal(sideOf([[0, 200, 400, 200]]), 'above');
  assert.equal(sideOf([[0, 200, 400, 200], [200, 200, 200, 0]]), 'below');
  // (where each side has some, the one it covers the least of)
  assert.equal(sideOf([[0, 200, 400, 200], [200, 0, 200, 400], [195, 0, 195, 200]]), 'below');
  // (on a map that is turned, where they are on the screen: a way north goes to the east)
  assert.equal(sideOf([[0, 0, 0, -200]], { at: { x: 200, y: 200, turn: Math.PI / 2 } }), 'left');
  const { left, y, box } = placeStopNames([{ key: 'a', x: 200, y: 200, w: 20, h: 16, width: 100, tall: 16, space: 8, must: true }], [[0, 200, 400, 200]], CORNER, { width: 400, height: 400, covered: [], taken: [] }).get('a');
  assert.deepEqual([left, y, box], [150, 200 - 8 - 6 - 8, [148, 170, 104, 16]]);
});

test('the name of a stop is in sight and clear of others first, and stays where it is unless another side is much better', () => {
  const east = [[200, 200, 400, 200]];
  assert.equal(sideOf(east, { name: { x: 60 }, taken: [] }), 'right');
  assert.equal(sideOf([[60, 200, 400, 200]], { name: { x: 60 } }), 'above');
  assert.equal(sideOf(east, { covered: [[0, 150, 150, 100]] }), 'above');
  assert.equal(sideOf(east, { taken: [[120, 190, 20, 20]] }), 'above');
  // (30 px of a way covered are no reason to move, all of it is)
  assert.deepEqual([sideOf([[200, 200, 245, 200]], { before: new Map([['a', { side: 'right' }]]) }), sideOf(east, { before: new Map([['a', { side: 'right' }]]) })], ['right', 'left']);
  // (the ways of the next connection are the last to be covered)
  const some = [[200, 200, 280, 200], [0, 200, 180, 200], [100, 178, 300, 178], [100, 222, 300, 222]];
  assert.deepEqual([sideOf(some), sideOf(some, { first: new Set([some[0]]) })], ['right', 'left']);
  // (one that need not be there has no place where it would be cut off, or on something)
  const boxed = [[120, 190, 20, 20], [250, 190, 20, 20], [190, 170, 20, 10], [190, 215, 20, 10]];
  assert.deepEqual([sideOf([], { taken: boxed, name: { must: false } }), sideOf([], { taken: boxed }), sideOf([], { taken: boxed.slice(0, 3), name: { must: false } })], [null, 'right', 'below']);
  // (above and below it moves along to stay in sight and beside the buttons there, but not off its stop)
  const lefts = (x, more = {}) => placeStopNames([{ key: 'a', x, y: 200, w: 20, h: 16, width: 100, tall: 16, space: 8, must: true }], [[0, 200, 400, 200]], CORNER, { width: 400, height: 400, covered: [], taken: [], ...more }).get('a');
  assert.deepEqual([lefts(30), lefts(380), lefts(200)].map(({ side, left }) => [side, left]), [['above', 4], ['above', 296], ['above', 150]]);
  assert.deepEqual([lefts(300, { covered: [[330, 150, 40, 100]] }).left, lefts(300, { covered: [[330, 210, 40, 100]] }).left, lefts(30, { covered: [[0, 150, 20, 100]] }).left], [226, 250, 24]);
  assert.deepEqual([lefts(3).left, lefts(397).left], [3, 297]);
  // (one that is cut off is worse than one that lies across a way)
  assert.equal(sideOf([[60, 200, 400, 200]], { name: { x: 20 }, taken: [[10, 160, 60, 20], [10, 220, 60, 20]] }), 'right');
  assert.equal(sideOf([[293, 200, 293, 400]], { name: { x: 285 } }), 'left');
  assert.equal(sideOf([[0, 178, 400, 178], [0, 222, 400, 222], [100, 0, 100, 400], [110, 0, 110, 400]], { name: { x: 295 }, covered: [] }), 'left');
  // (its own mark is not in its way)
  assert.equal(sideOf([], { taken: [[185, 187, 30, 26]], name: { must: false } }), 'right');
  // (but a name that lies over it is: each side of it is on that)
  assert.equal(sideOf([], { taken: [[100, 170, 250, 60]], name: { must: false } }), null);
  // (close beside a mark is no reason to lie across a way, on it is)
  const past = [[200, 200, 400, 200], [100, 178, 300, 178], [100, 222, 300, 222]];
  assert.deepEqual([sideOf(past, { taken: [[120, 180, 10, 10]] }), sideOf(past, { taken: [[120, 185, 10, 10]] })], ['left', 'right']);
  // (and the second keeps clear of the first)
  const two = placeStopNames([{ key: 'a', x: 200, y: 200, w: 20, h: 16, width: 100, tall: 16, space: 8, must: true }, { key: 'b', x: 200, y: 214, w: 20, h: 16, width: 100, tall: 16, space: 8, must: true }], [], CORNER, { width: 400, height: 400, covered: [], taken: [] });
  assert.deepEqual([two.get('a').side, two.get('b').side], ['right', 'left']);
});

test('the way nearest to a place is found as far as a tap reaches, on a turned map too', () => {
  const ways = [[0, 0, 100, 0], [0, 10, 100, 10], [0, 0]];
  assert.deepEqual(nearestWay(ways, CORNER, { x: 50, y: 7 }, 8), { k: 1, x: 50, y: 10, far: 3 });
  assert.deepEqual(nearestWay(ways, CORNER, { x: 50, y: -8 }, 8), { k: 0, x: 50, y: 0, far: 8 });
  assert.equal(nearestWay(ways, CORNER, { x: 50, y: -9 }, 8), null);
  assert.equal(nearestWay(ways, CORNER, { x: 109, y: 5 }, 8), null);
  // (on a way of many points each of its parts counts, also between two of the stretches it is looked at in)
  const long = Array.from({ length: 400 }, (_, i) => [10 * i, 0]).flat();
  assert.ok(Array.from({ length: 798 }, (_, i) => 5 * i + 2).every((x) => { const found = nearestWay([long], CORNER, { x, y: 3 }, 8); return found.x === x && found.far === 3; }));
  // (of two on the same tracks the first, not the one that happens to be a hair nearer)
  assert.equal(nearestWay([[0, 0, 100, 0], [0, 0.4, 100, 0.4]], CORNER, { x: 50, y: 3 }, 8).k, 0);
  // (nor for a finger, which covers several: the first of those it is on, not of all within reach)
  const three = [[0, 0, 100, 0], [0, 10, 100, 10], [0, 20, 100, 20]];
  assert.deepEqual([nearestWay(three, CORNER, { x: 50, y: 14 }, 22).k, nearestWay(three, CORNER, { x: 50, y: 8 }, 22, 10).k, nearestWay(three, CORNER, { x: 50, y: 19 }, 22, 10)], [1, 0, { k: 1, x: 50, y: 10, far: 1 }]);
  const turned = nearestWay(ways, { x: 200, y: 200, turn: Math.PI / 2 }, { x: 203, y: 250 }, 8);
  assert.deepEqual([turned.k, Math.round(turned.x), Math.round(turned.y), Math.round(turned.far)], [0, 200, 250, 3]);
});
