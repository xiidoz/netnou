import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RIDES } from '../server/lib/timetable.js';
import { network } from './network.js';

// Stations on one meridian (see network.js): 0.09° is 10 km, 0.99° is 110 km.
const STOPS = { A: 49.5, B: 49.52, C: 49.54, D: 49.9, E: 50.2, F: 50.3, G: 50.55 };
const FAR = ['A 08:00', 'D 09:00', 'E 10:00', 'G 11:00'];

/** The kind of ride each line of a timetable of these trips is, by its name. */
async function kindsOf(trips, types = {}) {
  const timetable = await network({ stops: STOPS, trips, types });
  return { timetable, kind: Object.fromEntries(timetable.routes.short.map((name, r) => [name, RIDES[timetable.rideKinds[r]]])) };
}

test('a bus that goes far, with long stretches between its stops, is a long-distance bus', async () => {
  const { timetable, kind } = await kindsOf([['X10', 'far', FAR], ['36', 'town', ['A 08:00', 'B 08:05', 'C 08:10']]]);
  assert.equal(kind.X10, 'coach');
  assert.equal(kind[36], 'bus');
  assert.deepEqual(timetable.rides, ['bus', 'coach'], 'the kinds there are, the long-distance buses last');
  assert.deepEqual(timetable.kinds, ['bus'], 'on the map it is a bus as before');
});

test('a bus is a regional one where it goes less than 110 km, or stops often on its way', async () => {
  const { timetable, kind } = await kindsOf([
    ['88S', 'near', ['A 08:00', 'D 09:00', 'E 10:00', 'F 10:30']], // 89 km
    ['600', 'often', ['A 08:00', 'B 08:05', 'C 08:10', 'D 09:00', 'E 10:00', 'E 10:01', 'E 10:02', 'E 10:03', 'G 11:00']],
  ]);
  assert.deepEqual(kind, { '88S': 'bus', 600: 'bus' });
  assert.deepEqual(timetable.rides, ['bus']);
});

test('a line is a long-distance bus with all its trips, also with one that goes only a part of the way', async () => {
  const { timetable } = await kindsOf([['X10', 'far', FAR], ['X10', 'part', ['A 12:00', 'D 13:00']]]);
  assert.deepEqual([...timetable.rideKinds].map((kind) => RIDES[kind]), ['coach']);
});

test('a bus in the place of a regional train is no long-distance bus, however far it goes', async () => {
  const { kind } = await kindsOf([['RE1', 'a', FAR], ['S 6', 'b', FAR], ['RB57', 'c', FAR], ['MEX12', 'd', FAR]]);
  assert.deepEqual(kind, { RE1: 'bus', 'S 6': 'bus', RB57: 'bus', MEX12: 'bus' });
});

test('what the feed gives as a coach is one, whatever its way, and trains keep their kind', async () => {
  const { kind } = await kindsOf([['N1', 'coach', ['A 08:00', 'B 08:10']], ['IC 61', 'train', FAR], ['RE 7', 'other', FAR]], { N1: 202, 'IC 61': 2, 'RE 7': 2 });
  assert.deepEqual(kind, { N1: 'coach', 'IC 61': 'longdistance', 'RE 7': 'regional' });
});
