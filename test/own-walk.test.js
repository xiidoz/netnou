// What a page is sent to find the walk from where its visitor is (#449): the
// footpaths around the square of the stop next to them.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reachStep, squareOf } from '../public/footpaths.js';
import { MOST_NODES, OwnWalks } from '../server/lib/own-walk.js';

const M_PER_DEG = 111_320;
const EAST = M_PER_DEG * Math.cos((49.45 * Math.PI) / 180);
/** A place some metres north and east of the middle of the square 49.45, 11.07. */
const at = (north, east) => ({ lat: 49.45 + north / M_PER_DEG, lon: 11.07 + east / EAST });

/** The answers for stops [[north, east] of the stop, those of its platforms, whether nothing leaves there], with what the footpaths were asked for. */
function answers(list) {
  const asked = [];
  const stops = { lat: [], lon: [] };
  const add = (spot) => {
    const { lat, lon } = at(...spot);
    stops.lon.push(lon);
    return stops.lat.push(lat) - 1;
  };
  const platformsOf = new Map();
  const stations = list.map(([spot, platforms], i) => {
    const { lat, lon } = at(...spot);
    platformsOf.set(add(spot), platforms.map(add));
    return { id: `s${i}`, lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5 };
  });
  const numbers = [...platformsOf.keys()];
  const timetable = {
    stations,
    stops,
    stationService: list.map(([, , none]) => (none ? 0 : 5)),
    stopIndex: { get: (id) => numbers[Number(id.slice(1))] },
    platformsOf: (station) => platformsOf.get(station),
  };
  const footpaths = {
    within(middle, radius, most) {
      asked.push({ middle, radius, most });
      return { radius: Math.min(radius, 9000), nodes: [1, 2], links: { from: [], to: [], points: [] }, steps: [] };
    },
  };
  const own = new OwnWalks(footpaths, timetable);
  return { asked, own, of: (reach) => own.around([49.45, 11.07], reach) };
}
const HALF = Math.hypot(0.005 * M_PER_DEG, 0.005 * EAST);
const near = (actual, expected, by) => assert.ok(Math.abs(actual - expected) <= by, `${actual}, not ${expected}`);

test('a place is told as the square of about a kilometre it is in, and how far one walks in steps of 500 m', () => {
  assert.deepEqual(squareOf({ lat: 49.44561, lon: 11.0821 }), [49.45, 11.08]);
  assert.deepEqual(squareOf({ lat: 49.4541, lon: 11.0749 }), [49.45, 11.07]);
  assert.deepEqual(squareOf({ lat: -0.001, lon: 0.0151 }), [0, 0.02]);
  assert.deepEqual([1, 250, 500, 501, 833, 1000, 2500, 3500, 9000, NaN].map(reachStep), [500, 500, 500, 1000, 1000, 1000, 2500, 3500, 3500, 1000]);
});

test('the footpaths go as far as one walks from anywhere a stop of the square is the nearest one', () => {
  // stops 400 m apart to all sides, far beyond the square
  const grid = [];
  for (let north = -8000; north <= 8000; north += 400) for (let east = -8000; east <= 8000; east += 400) grid.push([[north, east], [[north, east]]]);
  const town = answers(grid);
  town.of(1000);
  // (between four stops one is 283 m from each of them, but the one they go to counts for none: then at most 400 m from another)
  near(town.asked[0].radius, HALF + 1000 + 400, 60);
  assert.deepEqual(town.asked[0].middle, { lat: 49.45, lon: 11.07 });
  assert.equal(town.asked[0].most, MOST_NODES);
  town.of(3500);
  near(town.asked[1].radius - town.asked[0].radius, 2500, 1);
  // one stop alone: as far as the longest walk that is offered leads
  const alone = answers([[[0, 0], [[0, 0]]]]);
  alone.of(1000);
  near(alone.asked[0].radius, HALF + 1000 + 2700, 20);
  // (where nothing leaves nobody starts; nor from a stop beside the square)
  const none = answers([[[0, 0], [[0, 0]], true], [[900, 0], [[900, 0]]]]);
  none.of(1000);
  near(none.asked[0].radius, HALF + 1000, 1);
});

test('with the footpaths come the platforms of the stops on them, where these are not the stop itself', () => {
  const { of } = answers([
    [[0, 0], [[0, 0]]], // one platform, at the stop
    [[100, 0], [[120, 0], [80, 0], [80.2, 0]]], // two, one of them for two ways
    [[-300, 200], [[-300, 260]]], // one, beside it
    [[20_000, 0], [[20_010, 0], [19_990, 0]]], // far away
  ]);
  const { at: middle, stops, radius, nodes } = of(1000);
  assert.deepEqual([middle, nodes], [[49.45, 11.07], [1, 2]]);
  assert.ok(radius > 1600);
  // (in units of 1e-5 degrees from the middle, some metre: the place of the stop first)
  assert.deepEqual(stops, [[90, 0, 108, 0, 72, 0], [-269, 276, -269, 359]]);
  // (one with its only platform where it is comes along where it could be taken for another of them)
  const beside = answers([[[0, 0], [[0, 0]]], [[1.2, 1], [[60, 0]]], [[4, 0], [[4, 0]]]]).of(1000);
  assert.deepEqual(beside.stops, [[1, 1, 54, 0], [0, 0, 0, 0]]);
});

test('the answer for a square is put together once, and those asked for last are kept', () => {
  const { own, asked } = answers([[[0, 0], [[0, 0]]]]);
  const answer = own.answer([49.45, 11.07], 1000);
  assert.equal(JSON.parse(answer.body).at[1], 11.07);
  assert.match(answer.etag, /^"[0-9a-f]{16}"$/);
  assert.equal(own.answer([49.45, 11.07], 1000), answer);
  assert.equal(asked.length, 1);
  own.answer([49.45, 11.07], 1500);
  assert.equal(asked.length, 2);
  for (let i = 0; i < 28; i++) own.answer([50, i], 1000);
  assert.equal(own.answer([49.45, 11.07], 1000), answer);
  // (30 of them, the one asked for longest ago goes first)
  own.answer([50, 28], 1000);
  assert.equal(asked.length, 31);
  assert.equal(own.answer([49.45, 11.07], 1000), answer);
  own.answer([49.45, 11.07], 1500);
  assert.equal(asked.length, 32);
});

test('without footpaths the answer has none, and the page reckons the walk', () => {
  const none = new OwnWalks({ within: () => null }, { stations: [], stationService: [] }).around([49.45, 11.07], 1000);
  assert.deepEqual(none, { at: [49.45, 11.07], radius: 0, nodes: [], links: { from: [], to: [], points: [] }, steps: [], stops: [] });
});
