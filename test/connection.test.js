// A connection rebuilt from its rides (#430, server/lib/connection.js), and
// its address (public/address.js, server/lib/addresses.js), on the small
// networks of network.js.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAddress } from '../public/address.js';
import { Addresses } from '../server/lib/addresses.js';
import { alongRides, connectionOf, hasRun, readRides, waysOf, waysOnFoot } from '../server/lib/connection.js';
import { answerOf } from '../server/lib/journeys-thread.js';
import { Journeys } from '../server/lib/journeys.js';
import { addDays, localClock, localDate, momentOf, setTimeZone } from '../server/lib/time.js';
import { at, live, MONDAY, network } from './network.js';

/** The connections a search finds, as journeys.js gives them. */
const searched = (timetable, { from, to, since, change = 60, pace = 5, realtime = null }) => new Journeys(timetable).connections({ from: timetable.stopIndex.get(from), to: timetable.stopIndex.get(to), since: at(since), change, pace, realtime }).connections;
/** The rides of a connection, as one asks for it by them. */
const ridesOf = ({ legs }) => legs.flatMap(({ ride }) => (ride ? [{ t: ride.t, date: ride.date, board: ride.board, alight: ride.alight }] : []));
const rebuilt = (timetable, realtime, rides, { from, to, pace = 5 }) => connectionOf(timetable, realtime, rides, { from: timetable.stopIndex.get(from), to: timetable.stopIndex.get(to), pace });
const ride = (timetable, id, board, alight, date = MONDAY) => ({ t: timetable.tripIndex.get(id), date, board, alight });

// A walk away from A2 is A; from B, 557 m north, is Z; from D, 334 m, is D2.
// The trips z1 and c1 are one vehicle.
const STOPS = { A: 49.40, A2: 49.4054, B: 49.42, Z: 49.425, C: 49.45, D: 49.47, D2: 49.473 };
const TRIPS = [
  ['4', 'a1', ['A 08:00', 'B 08:10']],
  ['9', 'z1', ['Z 08:25', 'C 08:40'], { block: 'K' }],
  ['7', 'c1', ['C 08:42', 'D 09:00'], { block: 'K' }],
  ['4', 'a2', ['A 23:50', 'B 24:05']],
  ['9', 'z2', ['Z 24:20', 'C 24:40', 'D 25:00']],
  // (early in the morning: the two ends one only walks from and to are stations of the timetable by it)
  ['6', 'x1', ['A2 04:00', 'D2 04:30']],
];

test('a connection asked for by its rides is the one the search found: its times, walks and changes', async () => {
  const timetable = await network({ stops: STOPS, trips: TRIPS });
  const realtime = live(timetable, { a1: { delays: [null, 120] }, z1: { delays: [60, 180] } });
  for (const asked of [
    { from: 'A', to: 'D', since: '07:55', realtime },
    // (a walk at the start, one at the end)
    { from: 'A2', to: 'D2', since: '07:30', pace: 3 },
    { from: 'A2', to: 'D2', since: '07:30', realtime },
    // (over midnight)
    { from: 'A', to: 'D2', since: '23:00' },
  ]) {
    const found = searched(timetable, asked);
    assert.ok(found.length, JSON.stringify({ ...asked, realtime: !!asked.realtime }));
    // (what missing a change leaves is of the search alone, #470)
    for (const { ride } of found.flatMap(({ legs }) => legs)) delete ride?.stranded;
    for (const connection of found) assert.deepEqual(rebuilt(timetable, asked.realtime ?? null, ridesOf(connection), asked), connection);
  }
});

test('the way of a walk is looked for from the platform where a ride ends to that of the next one; at the start and the end, from and to any of the stop\'s', async () => {
  const timetable = await network({
    stops: { A: 49.4000, A1: [49.4000, 'A'], A2: [49.4010, 'A'], B: 49.4040, B1: [49.4040, 'B'], B2: [49.4050, 'B'], C: 49.45, C1: [49.45, 'C'], C2: [49.4490, 'C'], D: 49.4540, D1: [49.4540, 'D'], D2: [49.4545, 'D'], E: 49.47, F: 49.4740, F1: [49.4740, 'F'], F2: [49.4745, 'F'] },
    trips: [
      ['4', 'b-c', ['B2 08:10', 'C1 08:30']], ['5', 'd-e', ['D1 08:50', 'E 09:00']],
      ['9', 'x', ['A1 05:00', 'A2 05:01', 'B1 05:02', 'C2 05:05', 'D2 05:10', 'F1 05:20', 'F2 05:21']],
    ],
  });
  const stop = (id) => timetable.stopIndex.get(id);
  const { legs } = connectionOf(timetable, null, [ride(timetable, 'b-c', 0, 1), ride(timetable, 'd-e', 0, 1)], { from: stop('A'), to: stop('F'), pace: 5 });
  assert.deepEqual(legs.map((leg) => Object.keys(leg)[0]), ['walk', 'ride', 'walk', 'ride', 'walk']);
  const ids = (stops) => Array.from(stops, (s) => timetable.stops.id.get(s));
  assert.deepEqual(waysOnFoot(timetable, legs, { way: (from, to) => [ids(from), ids(to)] }), [[['A1', 'A2'], ['B2']], null, [['C1'], ['D1']], null, [['E'], ['F1', 'F2']]]);
  // (each with how long the walk is, so that it is not looked for further away)
  const lengths = [];
  waysOnFoot(timetable, legs, { way: (from, to, metres) => (lengths.push(metres), []) });
  assert.deepEqual(lengths, legs.flatMap(({ walk }) => (walk ? [walk.metres] : [])));
  // (no footpath near one of them: from any platform of the stop to any of the other)
  assert.deepEqual(waysOnFoot(timetable, legs, { way: (from, to) => (from.length + to.length > 2 ? [ids(from), ids(to)] : null) })[2], [['C1', 'C2'], ['D1', 'D2']]);
});

test('of several connections each way is once, and each walk beside the ride it comes before (#438)', async () => {
  const timetable = await network({
    stops: STOPS,
    // (r1 and r2 run the same way, s1 as well, but is of another kind)
    trips: [['4', 'r1', ['A 08:00', 'B 08:10']], ['4', 'r2', ['A 08:20', 'B 08:30']], ['9', 'z1', ['Z 08:45', 'C 09:00', 'D 09:20']], ['S', 's1', ['A 08:05', 'B 08:12']], ['6', 'x1', ['A2 04:00', 'D2 04:30']]],
    types: { S: 0 },
  });
  const [from, to] = ['A2', 'D'].map((id) => timetable.stopIndex.get(id));
  const foot = { way: (a, b, metres) => [metres] };
  const asked = [
    [ride(timetable, 'r1', 0, 1), ride(timetable, 'z1', 0, 2)],
    [ride(timetable, 'r2', 0, 1), ride(timetable, 'z1', 0, 2)],
    [ride(timetable, 'nothing', 0, 1)],
    [ride(timetable, 's1', 0, 1), ride(timetable, 'z1', 0, 2)],
  ];
  const { ways, connections } = waysOf(timetable, asked, { from, to, pace: 5 }, foot);
  assert.deepEqual(ways.map(({ mode, stops }) => [mode, stops.map(({ station }) => station)]), [['bus', ['A', 'B']], ['bus', ['Z', 'D']], ['tram', ['A', 'B']]]);
  assert.deepEqual(ways[1].path, timetable.ride(timetable.tripIndex.get('z1'), MONDAY, 0, 2, null).path);
  assert.deepEqual(ways[0].stops, [{ station: 'A', lat: 49.4, lon: 11 }, { station: 'B', lat: 49.42, lon: 11 }]);
  // (a place for the walk before each ride and for the one after the last: here none)
  const walks = [[timetable.metresBetween(from, timetable.stopIndex.get('A'))], [timetable.metresBetween(timetable.stopIndex.get('B'), timetable.stopIndex.get('Z'))], null];
  assert.deepEqual(connections, [{ rides: [0, 1], walks, before: [null, null] }, { rides: [0, 1], walks, before: [null, null] }, null, { rides: [2, 1], walks, before: [null, null] }]);
});

test('with the ways comes how a vehicle gets to where one gets on, once for all trips that run there alike (#438)', async () => {
  const timetable = await network({
    stops: { A: 49.40, B: 49.42, C: 49.44, D: 49.46 },
    trips: [['4', 'a1', ['A 08:00', 'B 08:10/08:11', 'C 08:19/08:20', 'D 08:30']], ['4', 'a2', ['A 08:20', 'B 08:30/08:31', 'C 08:39/08:40', 'D 08:50']], ['4', 'slow', ['A 09:00', 'B 09:15', 'C 09:30', 'D 09:40']]],
  });
  const [from, to] = ['C', 'D'].map((id) => timetable.stopIndex.get(id));
  const { ways, before, connections } = waysOf(timetable, ['a1', 'a2', 'slow'].map((trip) => [ride(timetable, trip, 2, 3)]), { from, to, pace: 5 }, { way: () => null });
  const path = [49.4, 11, 49.42, 11, 49.42, 11, 49.44, 11];
  // (of each stop before, which point of the way it is, and how long before it leaves there it leaves here, by the timetable)
  assert.deepEqual(before, [{ path, calls: [[0, -1200], [2, -540]] }, { path, calls: [[0, -1800], [2, -900]] }]);
  assert.deepEqual(connections.map((one) => one.before), [[0], [0], [1]]);
  assert.equal(ways.length, 1);
  // (none where it begins there)
  const t = timetable.tripIndex.get('a1');
  assert.deepEqual([timetable.wayTo(t, 0), timetable.wayTo(t, 1)], [null, { path: path.slice(0, 4), calls: [[0, -660]] }]);
});

test('a connection stays the one it is when its first ride gets later than the next one leaves: the minutes to change go below none', async () => {
  const timetable = await network({ stops: { A: 49.40, B: 49.42, D: 49.46 }, trips: [['4', 'a1', ['A 08:00', 'B 08:10']], ['9', 'b1', ['B 08:20', 'D 08:40']], ['9', 'b2', ['B 08:50', 'D 09:10']]] });
  const asked = { from: 'A', to: 'D', since: '07:55' };
  const [first] = searched(timetable, asked);
  const late = live(timetable, { a1: { delays: [720, 720] }, b1: { delays: [0, 0] } });
  const now = rebuilt(timetable, late, ridesOf(first), asked);
  const { connections: [answer] } = answerOf(timetable, { connections: [now], walk: null, later: null }, at('08:00'));
  assert.deepEqual(answer.legs.map((leg) => [leg.line, leg.change]), [['4', null], ['9', -2]]);
  assert.deepEqual([answer.departure, answer.arrival], [at('08:12'), at('08:40')]);
  // (it has run once its last ride is in, and any other: not while the first, later still, is on its way)
  assert.deepEqual([hasRun(now, at('08:39')), hasRun(now, at('08:41'))], [false, true]);
  const later = rebuilt(timetable, live(timetable, { a1: { delays: [2700, 2700] }, b1: { delays: [0, 0] } }), ridesOf(first), asked);
  assert.deepEqual([hasRun(later, at('08:41')), hasRun(later, at('08:54')), hasRun(later, at('08:56'))], [false, false, true]);
  // (and where its trip does not run, or passes a stop: the times it would have)
  const gone = live(timetable, { a1: { cancelled: true }, b1: { skipped: [1, 0] } });
  assert.deepEqual([rebuilt(timetable, gone, ridesOf(first), asked)].map(({ departure, arrival, changes }) => [departure, arrival, changes]), [[at('08:00'), at('08:40'), 1]]);
});

test('the minutes to change are those between the two times as they are shown, the delays in whole minutes', async () => {
  const timetable = await network({
    stops: { A: 49.40, B: 49.42, Z: 49.425, C: 49.45, D: 49.46 },
    trips: [['4', 'a1', ['A 08:00', 'B 08:24']], ['9', 'b1', ['B 08:30', 'D 08:40']], ['7', 'z1', ['Z 08:40', 'C 08:50']], ['S', 's1', ['B 08:25:40', 'D 08:35']]],
  });
  const changeAt = (to, trip, arrDelay, depDelay) => {
    const realtime = live(timetable, { a1: { delays: [null, arrDelay] }, [trip]: { delays: [depDelay, null] } });
    const connection = rebuilt(timetable, realtime, [ride(timetable, 'a1', 0, 1), ride(timetable, trip, 0, 1)], { from: 'A', to });
    return answerOf(timetable, { connections: [connection], walk: null, later: null }, at('08:00')).connections[0].legs.at(-1).change;
  };
  // (planned 6 minutes: 40 seconds late the first is in at 08:25, and the second leaves at 08:31)
  assert.deepEqual([[0, 0], [29, 0], [30, 0], [40, 0], [40, 40], [0, 40], [-40, 0], [320, 0], [340, 0]].map(([arr, dep]) => changeAt('D', 'b1', arr, dep)), [6, 6, 5, 5, 6, 7, 7, 1, 0]);
  // (planned 16 minutes, 9 of them for the walk)
  assert.deepEqual([[0, 0], [40, 0], [40, 40]].map(([arr, dep]) => changeAt('C', 'z1', arr, dep)), [7, 6, 7]);
  // (in at 08:24:30, shown as 08:25, and out at 08:25:50 or 08:25:29, planned with seconds and shown as 08:25: missed only without a whole minute between them)
  assert.deepEqual([[30, 10], [30, -11]].map(([arr, dep]) => changeAt('D', 's1', arr, dep)), [1, 0]);
});

test('beside a connection the vehicles of its lines count while they are on a stretch one rides, either way, and not before or after', async () => {
  const timetable = await network({
    stops: { W: 49.38, A: 49.40, B: 49.42, C: 49.44, D: 49.46, X: 49.48 },
    trips: [
      ['4', 'ridden', ['A 08:00', 'B 08:10', 'C 08:20', 'D 08:30']],
      ['4', 'behind', ['W 07:58', 'A 08:08/08:09', 'B 08:18', 'C 08:28/08:30', 'D 08:40']],
      ['4', 'back', ['D 07:55', 'C 08:07', 'B 08:15', 'A 08:25/08:26', 'W 08:35']],
      ['4', 'express', ['W 07:50', 'A 08:01', 'C 08:14', 'D 08:24']],
      // (only one stop of the stretch: it crosses it)
      ['4', 'crossing', ['W 07:50', 'B 08:07', 'X 08:20']],
      ['4', 'gone', ['A 07:30', 'B 07:40', 'C 07:50', 'D 08:20']],
      ['4', 'twice', ['A 07:55', 'B 08:06/08:07', 'X 08:20', 'B 08:30', 'C 08:40']],
      ['4', 'starts', ['B 08:05', 'C 08:15']],
      ['9', 'other', ['A 08:00', 'B 08:10', 'C 08:20']],
      ['9', 'on', ['C 08:25', 'D 08:35']],
    ],
  });
  const now = at('08:05') - 20;
  const rides = [ride(timetable, 'ridden', 0, 2), ride(timetable, 'on', 0, 1)];
  const along = (realtime, asked = rides) => Object.groupBy(alongRides(timetable, asked, timetable.vehicles(now, realtime)).map(({ id, from, until }) => ({ trip: id.replace(`_${MONDAY}`, ''), times: [from, until] })), ({ trip }) => trip);
  const times = (found) => Object.fromEntries(Object.entries(found).map(([trip, list]) => [trip, list.map((one) => one.times)]));
  assert.deepEqual(times(along(null)), {
    ridden: [[at('08:00'), at('08:20')]],
    behind: [[at('08:08'), at('08:30')]],
    back: [[at('08:07'), at('08:26')]],
    express: [[at('08:01'), at('08:14')]],
    // (twice on it, and off it in between; at its last stop it stands a moment longer)
    twice: [[at('07:55'), at('08:07')], [at('08:30'), at('08:40') + 15]],
    // (as it waits at its first stop)
    starts: [[at('08:05') - 30, at('08:15') + 15]],
  });
  // (late, it is there later)
  const late = live(timetable, { behind: { delays: [0, 120, 120, 180, 180] }, gone: { delays: [0, 0, 960, 960] } });
  const { behind, gone } = times(along(late));
  assert.deepEqual([behind, gone], [[[at('08:10'), at('08:33')]], [[at('07:40'), at('08:06')]]]);
  // (a line one takes twice: on each of its stretches)
  const again = [ride(timetable, 'ridden', 0, 1), ride(timetable, 'behind', 3, 4)];
  assert.deepEqual(times(along(null, again)).behind, [[at('08:08'), at('08:18')], [at('08:28'), at('08:40') + 15]]);
});

test('rides that are none, or that do not join, are no connection', async () => {
  const timetable = await network({ stops: STOPS, trips: [...TRIPS, ['5', 'once', ['A 08:00', 'B 08:10'], { service: 'MO' }]] });
  const none = (rides, ends = { from: 'A', to: 'D' }) => assert.equal(rebuilt(timetable, null, rides, ends), null);
  const good = [ride(timetable, 'a1', 0, 1), ride(timetable, 'z1', 0, 1), ride(timetable, 'c1', 0, 1)];
  assert.ok(rebuilt(timetable, null, good, { from: 'A', to: 'D' }));
  none([]);
  // (a trip unknown, one that does not run that day, calls it does not have or the wrong way round)
  none([{ ...good[0], t: undefined }]);
  none([ride(timetable, 'once', 0, 1, addDays(MONDAY, 1)), good[1], good[2]]);
  none([ride(timetable, 'a1', 0, 1, '20270101'), good[1], good[2]]);
  none([ride(timetable, 'a1', 0, 2), good[1], good[2]]);
  none([ride(timetable, 'a1', 1, 0), good[1], good[2]]);
  none([ride(timetable, 'a1', 1, 1), good[1], good[2]]);
  none([ride(timetable, 'a1', -1, 1), good[1], good[2]]);
  // (further apart than one walks: B and C, the start, the destination)
  none([good[0], good[2]]);
  none(good, { from: 'C', to: 'D' });
  none(good, { from: 'A', to: 'B' });
});

test('a connection somebody else has asked for opens whatever its walks: as far as one walks between two stations at all (#449)', async () => {
  // (B to X 3,496 m: 42 minutes at 5 km/h; to Y a few metres more than the walks are kept for)
  const timetable = await network({ stops: { A: 49.40, B: 49.42, X: 49.44416, Y: 49.4442, C: 49.45 }, trips: [['4', 'a1', ['A 08:00', 'B 08:10']], ['5', 'x1', ['X 08:55', 'C 09:00']], ['6', 'y1', ['Y 08:55', 'C 09:00']]] });
  const legs = (last) => rebuilt(timetable, null, [ride(timetable, 'a1', 0, 1), ride(timetable, last, 0, 1)], { from: 'A', to: 'C' })?.legs.map((leg) => leg.walk?.metres ?? 'ride') ?? null;
  assert.deepEqual(legs('x1'), ['ride', 3496, 'ride']);
  assert.equal(legs('y1'), null);
});

test('the rides asked for: each trip with its day, and the calls where one gets on and off; at most eight', () => {
  assert.deepEqual(readRides('21032_20261116.3.12,DB:v1_x.7_20261116.0.4'), [{ trip: '21032', date: '20261116', board: 3, alight: 12 }, { trip: 'DB:v1_x.7', date: '20261116', board: 0, alight: 4 }]);
  for (const wrong of [null, '', '21032_20261116', '21032_20261116.3', '21032.3.12', '21032_20261116.3.12,', '21032_20261116.-1.2', '21032_20261116.1.2.x', Array(9).fill('1_20261116.0.1').join(',')]) assert.equal(readRides(wrong), null, String(wrong));
  assert.equal(readRides(Array(8).fill('1_20261116.0.1').join(',')).length, 8);
});

test('the address of a connection is a short code; those written before, with all its stops, are read as well (#477)', () => {
  assert.deepEqual(parseAddress('c/1mhddt9byd565w2vg00gk0'), { type: 'connection', code: '1mhddt9byd565w2vg00gk0' });
  for (const wrong of ['c/', 'c/ä', 'c/1mhd/2', 'c', 'c/1mhd@49.4,11.0']) assert.equal(parseAddress(wrong), null, wrong);
  const stop = (name, number) => ({ type: 'stop', name, ...(number ? { number } : {}) });
  assert.deepEqual(parseAddress('stop/nuernberg-plaerrer/to/erlangen/2026-12-22/1345-u-3/nuernberg-plaerrer/nuernberg-hbf/1343-s1/nuernberg-hbf/erlangen/2'), {
    type: 'connection', from: stop('nuernberg-plaerrer'), to: stop('erlangen'), day: '2026-12-22',
    rides: [{ time: '1345', line: 'u-3', on: stop('nuernberg-plaerrer'), off: stop('nuernberg-hbf') }, { time: '1343', line: 's1', on: stop('nuernberg-hbf'), off: stop('erlangen', 2) }],
  });
  // (numbers of stops on either side, a line that is a number, a stop named by one)
  assert.deepEqual(parseAddress('stop/ried/2/to/au/3/2026-12-22/0005-10/ried/2/7/2359-9/7/2/au/3').rides, [{ time: '0005', line: '10', on: stop('ried', 2), off: stop('7') }, { time: '2359', line: '9', on: stop('7', 2), off: stop('au', 3) }]);
  assert.deepEqual(parseAddress('stop/a/to/b/2026-12-22/1200-s1/a/7/1230-9/7/b').rides, [{ time: '1200', line: 's1', on: stop('a'), off: stop('7') }, { time: '1230', line: '9', on: stop('7'), off: stop('b') }]);
  for (const wrong of ['stop/a/to/b/2026-12-22', 'stop/a/to/b/2026-12-22/2460-s1/a/b', 'stop/a/to/b/2026-12-22/1200-s1/a', 'stop/a/to/b/2026-12-22/1200/a/b', 'stop/a/2026-12-22/1200-s1/a/b', `stop/a/to/b/2026-12-22${'/1200-s1/a/b'.repeat(9)}`]) assert.equal(parseAddress(wrong), null, wrong);
  assert.equal(parseAddress(`stop/a/to/b/2026-12-22${'/1200-s1/a/b'.repeat(8)}`).rides.length, 8);
});

/** What the address of a connection names (Addresses.connectionNamed), in the ids of a test's network: its two ends, and each ride with its trip, its day and its two stops. */
function named(addresses, path) {
  const { timetable: tt } = addresses;
  const found = addresses.connectionNamed(parseAddress(path));
  const at = ({ t }, call) => tt.stops.id.get(tt.stationOf[tt.stopsOf(t)[call]]);
  return found && { ends: [found.from, found.to].map((i) => tt.stations[i].id).join('-'), leaves: `${localDate(found.leaves)} ${localClock(found.leaves)}`, rides: found.rides && found.rides.map((one) => [tt.tripId(one.t), one.date, at(one, one.board), at(one, one.alight)].join(' ')) };
}
const pathOf = (addresses, rides, [from, to] = ['A', 'D']) => addresses.connectionPath({ from: addresses.timetable.stopIndex.get(from), to: addresses.timetable.stopIndex.get(to) }, rides);

test('the address of a connection names its rides again, by when and where one gets on and off them, also in a later timetable', async () => {
  const timetable = await network({ stops: STOPS, trips: TRIPS });
  const addresses = new Addresses(timetable);
  const morning = [ride(timetable, 'a1', 0, 1), ride(timetable, 'z1', 0, 1), ride(timetable, 'c1', 0, 1)];
  const all = { ends: 'A-D', leaves: '20261116 0800', rides: [`a1 ${MONDAY} A B`, `z1 ${MONDAY} Z C`, `c1 ${MONDAY} C D`] };
  // (the start and the end once, and between them the three stops where one changes; the one of two rides in the same place once)
  assert.equal(pathOf(addresses, morning).length, 'c/'.length + 17 + 3 * 5 + 3 * 4);
  assert.deepEqual(named(addresses, pathOf(addresses, morning)), all);
  // (one that starts and ends with a walk)
  assert.deepEqual(named(addresses, pathOf(addresses, morning, ['A2', 'D2'])), { ...all, ends: 'A2-D2' });
  // (after midnight: the day is that of the clock where one gets on first, the trip one of the service day before)
  const night = [ride(timetable, 'a2', 0, 1), ride(timetable, 'z2', 0, 2)];
  assert.deepEqual(named(addresses, pathOf(addresses, night)), { ends: 'A-D', leaves: '20261116 2350', rides: [`a2 ${MONDAY} A B`, `z2 ${MONDAY} Z D`] });
  assert.deepEqual(named(addresses, pathOf(addresses, night.slice(1), ['Z', 'D'])), { ends: 'Z-D', leaves: '20261117 0020', rides: [`z2 ${MONDAY} Z D`] });

  // (other ids, and a trip of another line that leaves at the same minute)
  const later = await network({ stops: STOPS, trips: [['5', 'other', ['A 08:00', 'B 08:09']], ...TRIPS.map(([line, id, ...rest]) => [line, `new-${id}`, ...rest])] });
  assert.deepEqual(named(new Addresses(later), pathOf(addresses, morning)), { ...all, rides: all.rides.map((one) => `new-${one}`) });
  // (a timetable without one of the trips: its ends, and when it was to leave)
  const without = await network({ stops: STOPS, trips: TRIPS.filter(([, id]) => id !== 'z1') });
  assert.deepEqual(named(new Addresses(without), pathOf(addresses, morning)), { ...all, rides: null });
  // (and one without its start: nothing)
  const elsewhere = await network({ stops: { ...STOPS, A: 49.40 }, trips: TRIPS.filter(([, id]) => !id.startsWith('a')) });
  assert.equal(named(new Addresses(elsewhere), pathOf(addresses, morning)), null);
});

test('an address of a connection as they were written until #477 names it still', async () => {
  const timetable = await network({ stops: STOPS, trips: TRIPS });
  const addresses = new Addresses(timetable);
  assert.deepEqual(named(addresses, 'stop/a/to/d/2026-11-16/0800-4/a/b/0825-9/z/c/0842-7/c/d'), { ends: 'A-D', leaves: '20261116 0800', rides: [`a1 ${MONDAY} A B`, `z1 ${MONDAY} Z C`, `c1 ${MONDAY} C D`] });
  assert.deepEqual(named(addresses, 'stop/a/to/d/2026-11-16/2350-4/a/b/0020-9/z/d').rides, [`a2 ${MONDAY} A B`, `z2 ${MONDAY} Z D`]);
  // (another day, time, line or stop: none)
  for (const none of ['2026-11-21/0800-4/a/b', '2026-11-16/0801-4/a/b', '2026-11-16/0800-9/a/b', '2026-11-16/0800-4/b/a', '2026-11-16/0800-4/a/nirgends', '2026-11-16/0800-4/a/b/0826-9/z/c']) assert.equal(named(addresses, `stop/a/to/d/${none}`).rides, null, none);
  assert.equal(named(addresses, 'stop/a/to/nirgends/2026-11-16/0800-4/a/b'), null);
});

test('a connection that changes at a stop beyond the area is named by its address as well (#477)', async () => {
  // (W and W2, 334 m from it, lie north of the area; E is a station on its edge, with one platform on either side)
  const timetable = await network({
    stops: { A: 49.60, D: 49.62, W: 49.75, W2: 49.753, E: 49.6995, E1: [49.6995, 'E'], E2: [49.7003, 'E'] },
    trips: [['1', 'out', ['A 08:00', 'W 08:20']], ['2', 'back', ['W 08:30', 'D 08:50']], ['3', 'near', ['W2 08:40', 'D 09:00']], ['4', 'to-e', ['A 10:00', 'E1 10:10']], ['5', 'from-e', ['E2 10:20', 'D 10:40']]],
  });
  assert.ok(['W', 'W2'].every((id) => !timetable.stations.some((station) => station.id === id)));
  const addresses = new Addresses(timetable);
  for (const [first, second] of [['out', 'back'], ['out', 'near'], ['to-e', 'from-e']]) {
    const rides = [ride(timetable, first, 0, 1), ride(timetable, second, 0, 1)];
    assert.deepEqual(addresses.connectionNamed(parseAddress(pathOf(addresses, rides))).rides, rides, second);
  }
  assert.deepEqual(named(addresses, 'stop/a/to/d/2026-11-16/0800-1/a/w/0840-3/w2/d').rides, [`out ${MONDAY} A W`, `near ${MONDAY} W2 D`]);
});

test('stops of one name, and those whose codes are the same, are told apart by what leaves there', async () => {
  const timetable = await network({ stops: STOPS, trips: TRIPS });
  const addresses = new Addresses(timetable);
  const morning = [ride(timetable, 'a1', 0, 1), ride(timetable, 'z1', 0, 1), ride(timetable, 'c1', 0, 1)];
  const all = named(addresses, pathOf(addresses, morning));
  // (as of a quarter of a million stops a few have: here every stop has the code of every other)
  addresses.codes.fill(1234567);
  delete addresses.coded;
  assert.deepEqual(named(addresses, pathOf(addresses, morning)), all);
});

test('a ride caught only because it runs late is named by its planned time, before the ride to it has come in', async () => {
  const timetable = await network({ stops: { A: 49.40, B: 49.42, D: 49.46 }, trips: [['4', 'a1', ['A 08:00', 'B 08:10']], ['9', 'b1', ['B 07:55', 'D 08:20']]] });
  const realtime = live(timetable, { b1: { delays: [1500, 1500] } });
  const [first] = searched(timetable, { from: 'A', to: 'D', since: '07:55', realtime });
  const addresses = new Addresses(timetable);
  assert.deepEqual(addresses.connectionNamed(parseAddress(pathOf(addresses, ridesOf(first)))).rides, ridesOf(first));
});

test('a ride after a long wait is named with its day: not the same one of a day before, nor none', async () => {
  // (a bus on a Friday, and from B one that runs every day but the weekend, one that runs on the Friday as well, before one gets there)
  const timetable = await network({ stops: { A: 49.40, B: 49.42, D: 49.46 }, trips: [['4', 'a1', ['A 13:00', 'B 13:10']], ['8', 'b1', ['B 07:30', 'D 07:40']], ['9', 'b2', ['B 11:30', 'D 11:45']]] });
  const addresses = new Addresses(timetable);
  const [friday, monday] = [4, 7].map((days) => addDays(MONDAY, days));
  for (const id of ['b1', 'b2']) {
    const rides = [ride(timetable, 'a1', 0, 1, friday), ride(timetable, id, 0, 1, monday)];
    assert.deepEqual(addresses.connectionNamed(parseAddress(pathOf(addresses, rides))).rides, rides, id);
  }
});

test('in the night the clocks go back, a ride of the hour that comes twice is named as the one it is', async () => {
  // (the evening of the day before, and past midnight as the feed counts on: the second 02:30 is 26:30 and an hour)
  const timetable = await network({ stops: { A: 49.40, B: 49.42 }, trips: [['4', 'first', ['A 26:30', 'B 26:40'], { service: 'CLOCKS' }], ['4', 'second', ['A 27:30', 'B 27:40'], { service: 'CLOCKS' }]] });
  const addresses = new Addresses(timetable);
  const saturday = '20261024';
  for (const id of ['first', 'second']) {
    const rides = [ride(timetable, id, 0, 1, saturday)];
    const found = addresses.connectionNamed(parseAddress(pathOf(addresses, rides, ['A', 'B'])));
    assert.deepEqual([found.rides, localClock(found.leaves)], [rides, '0230'], id);
  }
});

test('the clock of the address is that of the instance, over a change of the clocks as well', async () => {
  setTimeZone('America/New_York');
  try {
    const timetable = await network({ stops: { A: 49.40, B: 49.42 }, trips: [['4', 'a1', ['A 08:00', 'B 08:10']]] });
    const addresses = new Addresses(timetable);
    const rides = [ride(timetable, 'a1', 0, 1)];
    const found = addresses.connectionNamed(parseAddress(pathOf(addresses, rides, ['A', 'B'])));
    assert.deepEqual([localDate(found.leaves), localClock(found.leaves), found.rides], ['20261116', '0800', rides]);
  } finally {
    setTimeZone('Europe/Berlin');
  }
});

test('the moment an address names by its day and its time, also on the days the clocks change', () => {
  const said = (day, time) => new Date(momentOf(day, time) * 1000).toISOString();
  assert.equal(said('20261116', '1337'), '2026-11-16T12:37:00.000Z');
  assert.deepEqual([said('20260329', '0130'), said('20260329', '0330'), said('20260329', '1337')], ['2026-03-29T00:30:00.000Z', '2026-03-29T01:30:00.000Z', '2026-03-29T11:37:00.000Z']);
  assert.deepEqual([said('20261025', '0130'), said('20261025', '0330'), said('20261025', '1337')], ['2026-10-24T23:30:00.000Z', '2026-10-25T02:30:00.000Z', '2026-10-25T12:37:00.000Z']);
});

test('a ride has its stops as the details of its trip have them, from where one gets on to where one gets off, and the way between', async () => {
  const timetable = await network({ stops: { A: 49.40, B: 49.42, C: 49.44, D: 49.46 }, trips: [['4', 'a1', ['A 08:00', 'B 08:10', 'C 08:20', 'D 08:30']]] });
  const realtime = live(timetable, { a1: { delays: [0, 60, 120, 180], skipped: [0, 0, 1, 0] } });
  const trip = timetable.trip('a1', MONDAY, realtime);
  const t = timetable.tripIndex.get('a1');
  assert.deepEqual(timetable.ride(t, MONDAY, 1, 3, realtime), { trip: `a1_${MONDAY}`, realtime: true, cancelled: false, path: [49.42, 11, 49.44, 11, 49.44, 11, 49.46, 11], stops: trip.stops.slice(1) });
  assert.deepEqual(timetable.ride(t, MONDAY, 0, 3, realtime).path, trip.path);
  assert.deepEqual(timetable.ride(t, MONDAY, 1, 3, realtime).stops.map(({ name, skipped }) => [name, skipped]), [['B', false], ['C', true], ['D', false]]);
  const gone = timetable.ride(t, MONDAY, 0, 1, live(timetable, { a1: { cancelled: true } }));
  assert.deepEqual([gone.realtime, gone.cancelled], [true, true]);
  assert.equal(timetable.ride(t, MONDAY, 0, 1, null).realtime, false);
});
