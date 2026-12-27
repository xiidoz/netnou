// The ways of several connections on the map (public/strands.js, #438): where
// kinds of transport share their tracks or their street, side by side.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layOut, placeLabels } from '../public/strands.js';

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
