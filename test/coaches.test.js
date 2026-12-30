import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Addresses } from '../server/lib/addresses.js';
import { MODES } from '../server/lib/timetable.js';
import { at, network } from './network.js';

// Stations on one meridian (see network.js): 0.09° is 10 km, 0.99° is 110 km.
const STOPS = { A: 49.5, B: 49.52, C: 49.54, D: 49.9, E: 50.2, F: 50.3, G: 50.55 };
const FAR = ['A 08:00', 'D 09:00', 'E 10:00', 'G 11:00'];
const TOWN = ['A 08:00', 'B 08:05', 'C 08:10'];

/** The kind of each line of a timetable of these trips, by its name. */
async function kindsOf(trips, types = {}) {
  const timetable = await network({ stops: STOPS, trips, types });
  return { timetable, kind: Object.fromEntries(timetable.routes.short.map((name, r) => [name, timetable.routeModes[r]])) };
}

test('a bus that goes far, with long stretches between its stops, is a long-distance bus', async () => {
  const { timetable, kind } = await kindsOf([['X10', 'far', FAR], ['36', 'town', TOWN]]);
  assert.deepEqual(kind, { X10: 'coach', 36: 'bus' });
  assert.deepEqual(timetable.kinds, ['bus', 'coach']);
  // (as numbers, for the search for connections in its own thread)
  assert.deepEqual([...timetable.rideKinds].map((number) => MODES[number]), ['coach', 'bus']);
});

test('a bus is a regional one where it goes less than 110 km, or stops often on its way', async () => {
  const { timetable, kind } = await kindsOf([
    ['88S', 'near', ['A 08:00', 'D 09:00', 'E 10:00', 'F 10:30']], // 89 km
    ['600', 'often', ['A 08:00', 'B 08:05', 'C 08:10', 'D 09:00', 'E 10:00', 'E 10:01', 'E 10:02', 'E 10:03', 'G 11:00']],
  ]);
  assert.deepEqual(kind, { '88S': 'bus', 600: 'bus' });
  assert.deepEqual(timetable.kinds, ['bus']);
});

test('a line is a long-distance bus with all its trips, also with one that goes only a part of the way', async () => {
  const { timetable, kind } = await kindsOf([['X10', 'far', FAR], ['X10', 'part', ['A 12:00', 'D 13:00']]]);
  assert.deepEqual(kind, { X10: 'coach' });
  assert.equal(timetable.lines.length, 1);
});

test('a bus in the place of a regional train is no long-distance bus, however far it goes', async () => {
  const { kind } = await kindsOf([['RE1', 'a', FAR], ['S 6', 'b', FAR], ['RB57', 'c', FAR], ['MEX12', 'd', FAR]]);
  assert.deepEqual(kind, { RE1: 'bus', 'S 6': 'bus', RB57: 'bus', MEX12: 'bus' });
});

test('what the feed gives as a coach is one, whatever its way, and trains keep their kind', async () => {
  const { timetable, kind } = await kindsOf([['N1', 'coach', ['A 08:00', 'B 08:10']], ['IC 61', 'train', FAR], ['RE 7', 'other', FAR]], { N1: 202, 'IC 61': 2, 'RE 7': 2 });
  assert.deepEqual(kind, { N1: 'coach', 'IC 61': 'longdistance', 'RE 7': 'regional' });
  assert.equal(timetable.lines.find((line) => line.name === 'N1').listed, undefined, 'the feed gives it as what it is');
});

test('a long-distance bus is one at its stops, on the map and in the departures', async () => {
  const { timetable } = await kindsOf([['X10', 'far', FAR], ['36', 'town', TOWN]]);
  const modes = Object.fromEntries(timetable.stations.map((station) => [station.name, station.modes]));
  assert.deepEqual(modes, { A: ['bus', 'coach'], B: ['bus'], C: ['bus'] });
  assert.deepEqual(timetable.departures('A', at('07:55'), null).departures.map(({ line, mode }) => `${mode} ${line}`).sort(), ['bus 36', 'coach X10']);
  assert.deepEqual(timetable.vehicles(at('08:02'), null).map(({ line, mode }) => `${mode} ${line}`).sort(), ['bus 36', 'coach X10']);
});

test('a long-distance bus is found by the kind a timetable gives it: an address, a favourite or a choice from before still names it', async () => {
  const { timetable } = await kindsOf([['X10', 'far', FAR], ['36', 'town', TOWN]]);
  const coach = timetable.lineNumber({ name: 'X10', mode: 'coach', agency: 'Teststadtwerke' });
  assert.ok(coach >= 0);
  assert.equal(timetable.lineNumber({ name: 'X10', mode: 'bus', agency: 'Teststadtwerke' }), coach);
  assert.deepEqual(timetable.lineVehicles(coach, [], () => '').listed, { modes: ['bus'], partly: false });
  const addresses = new Addresses(timetable);
  assert.equal(addresses.linePath(coach), 'line/teststadtwerke/coach/x10');
  assert.equal(addresses.line({ agency: 'teststadtwerke', mode: 'bus', name: 'x10' }), coach);
  // (and the other way round, where a newer timetable has only trips of it that go a part of the way)
  const later = await kindsOf([['X10', 'part', ['A 12:00', 'D 13:00']]]);
  assert.equal(later.kind.X10, 'bus');
  assert.equal(new Addresses(later.timetable).line({ agency: 'teststadtwerke', mode: 'coach', name: 'x10' }), 0);
  const left = (lines) => timetable.departures('A', at('07:55'), null, { lines }).departures.map(({ line }) => line);
  assert.deepEqual([left(['bus/x10']), left(['coach/x10']), left(['bus/36'])], [['X10'], ['X10'], ['36']]);
});

test('a stop where only a kind of the last places calls keeps it', async () => {
  const { timetable } = await kindsOf([['Taxi', 'called', ['A 08:00', 'B 08:10']], ['Seil', 'up', ['B 08:00', 'C 08:10']]], { Taxi: 1500, Seil: 7 });
  assert.deepEqual(Object.fromEntries(timetable.stations.map((station) => [station.name, station.modes])), { A: ['other'], B: ['cable', 'other'], C: ['cable'] });
});
