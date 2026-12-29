// The search for connections without some kinds of transport (#457,
// server/lib/journeys.js), on small networks drawn in each test (network.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Journeys } from '../server/lib/journeys.js';
import { localClock, localDate } from '../server/lib/time.js';
import { at, live, MONDAY, network } from './network.js';

const LINE = { A: 49.40, B: 49.42, C: 49.44, D: 49.46 };
const clock = (epoch) => (epoch === null ? null : `${localClock(epoch).slice(0, 2)}:${localClock(epoch).slice(2)}`);
/** The connections of an answer, each as the trips it rides: "slow", "one > two". */
const rides = (timetable, list) => list.map(({ legs }) => legs.filter(({ ride }) => ride).map(({ ride }) => timetable.tripId(ride.t)).join(' > '));

/** An answer of a search from A to C (or as given) without these kinds: the trips of its connections of that day, and all it says. */
function asked(timetable, { from = 'A', to = 'C', since = '08:00', without = [], arriveBy = null, ...more } = {}) {
  const answer = new Journeys(timetable).connections({
    from: timetable.stopIndex.get(from), to: timetable.stopIndex.get(to), since: at(since), change: 60, pace: 5, longest: 10, without,
    arriveBy: arriveBy && at(arriveBy), ...more,
  });
  return { ...answer, list: rides(timetable, answer.connections.filter(({ departure }) => localDate(departure) === MONDAY)) };
}

// A fast train and a slow one between the same stops, and a bus.
const TRAINS = {
  stops: LINE,
  trips: [
    ['IC 61', 'fast', ['A 08:10', 'C 08:20']],
    ['RE 1', 'slow', ['A 08:05', 'B 08:20', 'C 08:40']],
    ['36', 'bus', ['A 08:02', 'B 08:30', 'C 09:10']],
  ],
  types: { 'IC 61': 2, 'RE 1': 2 },
};

test('a kind left out is not ridden, and what is quickest without it is found; with none left out all is as before', async () => {
  const timetable = await network(TRAINS);
  assert.deepEqual(asked(timetable).list, ['fast']);
  assert.deepEqual(asked(timetable, { without: ['longdistance'] }).list, ['slow']);
  assert.deepEqual(asked(timetable, { without: ['longdistance', 'regional'] }).list, ['bus']);
  assert.deepEqual(asked(timetable, { without: ['longdistance', 'regional', 'bus'] }).list, []);
  // (a kind the timetable does not have, or none at all, changes nothing)
  assert.deepEqual(asked(timetable, { without: ['ferry'] }).list, ['fast']);
  assert.deepEqual(asked(timetable, { without: undefined }).list, ['fast']);
});

test('a kind is left out as well of the way back from a time to be there by, and of the last ones of a night', async () => {
  const timetable = await network(TRAINS);
  assert.deepEqual(asked(timetable, { since: '06:00', arriveBy: '08:50' }).list.at(-1), 'fast');
  const answer = asked(timetable, { since: '06:00', arriveBy: '08:50', without: ['longdistance'] });
  assert.deepEqual([answer.list, answer.inTime], [['slow'], true]);
  assert.deepEqual(asked(timetable, { since: '06:00', night: MONDAY, without: ['longdistance', 'bus'] }).list, ['slow']);
});

test('trains of two kinds on the same stops, one behind the other: only the one left out is not ridden', async () => {
  const timetable = await network({
    stops: LINE,
    trips: [
      ['RE 1', 're1', ['A 08:00', 'B 08:10', 'C 08:20']],
      ['IC 61', 'ic', ['A 08:30', 'B 08:40', 'C 08:50']],
      ['RE 1', 're2', ['A 09:00', 'B 09:10', 'C 09:20']],
    ],
    types: { 'IC 61': 2, 'RE 1': 2 },
  });
  assert.deepEqual(asked(timetable).list, ['re1', 'ic', 're2']);
  assert.deepEqual(asked(timetable, { without: ['longdistance'] }).list, ['re1', 're2']);
  assert.deepEqual(asked(timetable, { without: ['regional'] }).list, ['ic']);
});

test('a vehicle that goes on as a train of a kind left out is left where it does, and none is stayed on through one', async () => {
  // One train: as RE from A to B, as IC from there to C, and as RE again to D.
  const timetable = await network({
    stops: LINE,
    trips: [
      ['RE 1', 're', ['A 08:00', 'B 08:10'], { block: 'x' }],
      ['IC 61', 'ic', ['B 08:12', 'C 08:20'], { block: 'x' }],
      ['RE 1', 'on', ['C 08:22', 'D 08:30'], { block: 'x' }],
      ['36', 'bus', ['B 08:30', 'C 08:50', 'D 09:10']],
    ],
    types: { 'IC 61': 2, 'RE 1': 2 },
  });
  assert.deepEqual(asked(timetable).list, ['re > ic']);
  assert.deepEqual(asked(timetable, { without: ['longdistance'] }).list, ['re > bus']);
  assert.deepEqual(asked(timetable, { to: 'D' }).list, ['re > ic > on']);
  assert.deepEqual(asked(timetable, { to: 'D', without: ['longdistance'] }).list, ['re > bus']);
  // (the way back from a time to be there by goes through none either)
  assert.deepEqual(asked(timetable, { since: '06:00', to: 'D', arriveBy: '08:45', without: ['longdistance'] }).inTime, false);
});

test('long-distance buses are left out by themselves, and the other buses go on', async () => {
  const timetable = await network({
    stops: { A: 49.50, C: 49.54, M: 49.9, N: 50.2, Z: 50.55 },
    trips: [['X10', 'coach', ['A 08:10', 'M 09:00', 'N 10:00', 'Z 11:00']], ['36', 'bus', ['A 08:00', 'M 10:00']]],
  });
  assert.deepEqual(asked(timetable, { to: 'M' }).list, ['coach']);
  assert.deepEqual(asked(timetable, { to: 'M', without: ['coach'] }).list, ['bus']);
  assert.deepEqual(asked(timetable, { to: 'M', without: ['bus'] }).list, ['coach']);
});

test('live data: a late train of the kinds that are left is taken as without any left out', async () => {
  const timetable = await network(TRAINS);
  const realtime = live(timetable, { slow: { delays: [1800, 1800, 1800] } });
  assert.deepEqual(asked(timetable, { since: '08:20', without: ['longdistance'], realtime }).list, ['slow']);
});

test('that a missed change leaves nothing more that night counts every kind, and when one is there then only those one takes', async () => {
  // From A to B, where one changes for C. After the last regional train: either nothing, or a long-distance one.
  const evening = [['36', 'to', ['A 21:00', 'B 21:10']], ['RE 1', 'last', ['B 21:15', 'C 21:30']]];
  const morning = [['IC 61', 'early', ['B 04:50', 'C 05:00'], { service: 'WD' }], ['RE 1', 'first', ['B 05:20', 'C 05:40'], { service: 'WD' }]];
  const types = { 'IC 61': 2, 'RE 1': 2 };
  const stranded = (timetable, without) => asked(timetable, { since: '20:50', without }).connections[0].legs.at(-1).ride.stranded;
  const nothing = await network({ stops: LINE, trips: [...evening, ...morning], types });
  assert.deepEqual(Object.values(stranded(nothing, [])).map(clock), ['04:50', '05:00']);
  assert.deepEqual(Object.values(stranded(nothing, ['longdistance'])).map(clock), ['04:50', '05:40']);
  const train = await network({ stops: LINE, trips: [...evening, ...morning, ['IC 61', 'late', ['B 22:15', 'C 22:30']]], types });
  assert.equal(stranded(train, ['longdistance']), undefined);
});
