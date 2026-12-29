// The planned connections a visitor keeps with the bookmark (public/saved.js,
// #476): what is kept of them in the browser, how each stands, which is the
// next, and when one goes by itself.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inOrder, isSaved, keptOn, namesMatch, nextSaved, onCard, refreshed, savedFrom, savedItem, SOON_S, stateOf, withSaved } from '../public/saved.js';

const T = (hhmm, day = 16) => Date.parse(`2026-11-${day}T${hhmm}:00Z`) / 1000;
const day = (at) => new Date(at * 1000).toISOString().slice(0, 10);
const ride = (line, dep, arr, { late = null, change = null, on = 16, off = on } = {}) => ({
  kind: 'ride', trip: `${line}_202611${on}`, line, mode: 'suburban', to: 'Ziel',
  from: { station: 'a', name: 'Ab', platform: '', call: 0, dep: T(dep, on), depDelay: late === null ? null : late * 60 },
  until: { station: 'b', name: 'An', platform: '', call: 3, arr: T(arr, off), arrDelay: late === null ? null : late * 60 },
  change, rideOn: false,
});
const PLAERRER = { id: '1', name: 'Nürnberg Plärrer', town: 'Nürnberg', lat: 49.44809, lon: 11.0648, modes: ['tram'], path: 'stop/nuernberg-plaerrer' };
const ERLANGEN = { id: '2', name: 'Erlangen', town: 'Erlangen', lat: 49.59589, lon: 11.00201, modes: ['suburban'], path: 'stop/erlangen' };
/** An answer of api/connection: a connection of these legs, with its address. */
const answer = (legs, more = {}) => {
  const first = legs.find(({ kind }) => kind === 'ride');
  const at = new Date(first.from.dep * 1000).toISOString();
  return {
    now: T('08:00'), realtimeAt: T('08:00'), from: PLAERRER, to: ERLANGEN, list: 'stop/nuernberg-plaerrer/to/erlangen',
    path: `stop/nuernberg-plaerrer/to/erlangen/${at.slice(0, 10)}/${at.slice(11, 16).replace(':', '')}-${first.line.toLowerCase()}/nuernberg-plaerrer/erlangen`,
    connection: { departure: first.from.dep, arrival: legs.at(-1).until?.arr, changes: 0, legs, path: 'as a list has it' },
    rides: legs.filter(({ kind }) => kind === 'ride').map(() => ({ cancelled: false, stops: [{ skipped: false }, { skipped: false }] })), vehicles: [], ...more,
  };
};
const saved = (...items) => items.map((item) => savedItem(item));

test('a connection is kept with its address, its two ends and what was last known of it, and no more', () => {
  const walk = { kind: 'walk', from: { station: 'x', name: 'X' }, to: { station: 'a', name: 'Ab' }, metres: 300, minutes: 4, path: [49, 11, 49.1, 11.1] };
  const data = answer([walk, ride('S1', '09:34', '10:51', { late: 3 })]);
  const item = savedItem(data);
  assert.deepEqual(Object.keys(item).sort(), ['connection', 'from', 'now', 'path', 'realtimeAt', 'to', 'trouble']);
  assert.deepEqual([item.path, item.now, item.realtimeAt, item.trouble], [data.path, data.now, data.realtimeAt, null]);
  assert.deepEqual(item.from, { name: 'Nürnberg Plärrer', town: 'Nürnberg', lat: 49.44809, lon: 11.0648 });
  // (the way of a walk is long, and asked for again as it is opened)
  assert.deepEqual(item.connection.legs[0], { kind: 'walk', from: walk.from, to: walk.to, metres: 300, minutes: 4 });
  assert.equal(item.connection.legs[1].from.depDelay, 180);
  assert.deepEqual(data.connection.legs[0], walk, 'the open one keeps its way');
  // (as it comes out of the browser again)
  assert.deepEqual(savedFrom(JSON.parse(JSON.stringify([item]))), [item]);
});

test('what was stored is taken as far as it is a connection, whoever wrote it', () => {
  for (const stored of [null, undefined, 'x', 3, {}, [null], [3], [{}], [{ path: 'stop/a' }]]) assert.deepEqual(savedFrom(stored), []);
  const [good] = saved(answer([ride('S1', '09:34', '10:51')]));
  const broken = [
    { ...good, path: 'stop/nuernberg-plaerrer' },
    { ...good, from: { name: 'no place' } },
    { ...good, connection: null },
    { ...good, connection: { ...good.connection, legs: [] } },
    { ...good, connection: { ...good.connection, legs: [{ kind: 'walk', minutes: 3 }] } },
    { ...good, connection: { ...good.connection, legs: [{ ...good.connection.legs[0], from: { name: 'Ab', dep: 'noon' } }] } },
    { ...good, connection: { ...good.connection, legs: [{ kind: 'balloon' }] } },
    { ...good, now: 'x' },
  ];
  assert.deepEqual(savedFrom([...broken, good]), [good]);
  // (the same one twice, as two tabs may have written it, is one; what a later version adds is left out)
  assert.deepEqual(savedFrom([good, { ...good, more: 1 }]), [good]);
  assert.equal(savedFrom([{ ...good, trouble: 'a word of another version' }])[0].trouble, null);
  assert.equal(savedFrom([{ ...good, gone: true }])[0].gone, true);
});

test('one is kept once, by its address, until it is taken back; an answer takes the place of what was known', () => {
  const [a, b] = saved(answer([ride('S1', '09:34', '10:51')]), answer([ride('S1', '10:34', '11:51')]));
  const both = withSaved(withSaved([], a, true), b, true);
  assert.deepEqual([isSaved([], a.path), isSaved(both, a.path), withSaved(both, a, true).length], [false, true, 2]);
  assert.deepEqual(withSaved(both, a, false), [b]);
  const late = savedItem(answer([ride('S1', '09:34', '10:51', { late: 3 })]));
  assert.deepEqual(refreshed(both, a.path, late), [late, b]);
  // (one that was taken back while its answer was on its way does not come back)
  assert.deepEqual(refreshed([b], a.path, late), [b]);
});

test('they are listed in the order they leave, with their delays', () => {
  const items = saved(answer([ride('B', '10:00', '11:00', { on: 17 })]), answer([ride('S1', '09:34', '10:51', { late: 20 })]), answer([ride('S2', '09:40', '10:10')]));
  assert.deepEqual(inOrder(items).map(({ connection }) => connection.legs[0].line), ['S2', 'S1', 'B']);
});

test('one goes at the end of its day, but not while somebody rides it over midnight', () => {
  const items = saved(answer([ride('S1', '09:34', '10:51')]), answer([ride('N1', '23:30', '00:40', { off: 17 })]), answer([ride('S2', '08:00', '09:00', { on: 17 })]));
  const left = (now) => keptOn(items, now, day).map(({ connection }) => connection.legs[0].line);
  assert.deepEqual(left(T('23:59')), ['S1', 'N1', 'S2']);
  assert.deepEqual(left(T('00:01', 17)), ['N1', 'S2']);
  // (an hour after it was to arrive, as its delay may not have been heard of)
  assert.deepEqual(left(T('01:39', 17)), ['N1', 'S2']);
  assert.deepEqual(left(T('01:41', 17)), ['S2']);
  assert.deepEqual(left(T('00:01', 18)), []);
});

test('how one stands: gone from the timetable, cancelled, over, with a stop left out, or with a change that does not work', () => {
  const at = (data, now = T('09:00')) => stateOf(savedItem(data), now);
  const two = [ride('S1', '09:34', '10:00'), ride('S2', '10:05', '10:51', { change: 5 })];
  assert.equal(at(answer(two)), null);
  assert.equal(at(answer([two[0], { ...two[1], change: 0 }])), 'missed');
  const cancelled = answer(two, { rides: [{ cancelled: false, stops: [{}, {}] }, { cancelled: true, stops: [{}, {}] }] });
  assert.equal(at(cancelled), 'cancelled');
  const skipped = savedItem(answer(two, { rides: [{ cancelled: false, stops: [{}, { skipped: true }] }, { cancelled: false, stops: [{}, {}] }] }));
  assert.deepEqual([stateOf(skipped, T('09:00')), skipped.troubleAt], ['skipped', 'An']);
  assert.deepEqual(savedFrom([skipped]), [skipped]);
  // (over once it has arrived, not as it leaves; and one that never ran has not left)
  assert.deepEqual([at(answer(two), T('10:50')), at(answer(two), T('10:52'))], [null, 'over']);
  assert.equal(at(answer([two[0], { ...two[1], change: 0 }]), T('10:52')), 'over');
  assert.equal(at(cancelled, T('10:52')), 'cancelled');
  assert.equal(stateOf({ ...savedItem(answer(two)), gone: true }, T('10:52')), 'gone');
});

test('the next one is the first that is not over; one that does not run is passed over once its time has come', () => {
  const [s1, s2] = saved(answer([ride('S1', '09:34', '10:51')]), answer([ride('S2', '12:00', '12:30')], { from: ERLANGEN, to: PLAERRER }));
  const line = (items, now) => nextSaved(items, now)?.connection.legs[0].line ?? null;
  assert.deepEqual(['09:00', '10:00', '10:52', '12:31'].map((at) => line([s2, s1], T(at))), ['S1', 'S1', 'S2', null]);
  for (const off of [{ ...s1, gone: true }, { ...s1, trouble: 'cancelled' }]) {
    assert.deepEqual(['09:00', '09:33', '09:36'].map((at) => line([off, s2], T(at))), ['S1', 'S1', 'S2']);
  }
});

test('of several kept for the same way the next that runs comes before one that does not', () => {
  const [first, second, other] = saved(answer([ride('S1', '09:34', '10:51')]), answer([ride('S2', '09:54', '11:11')]), answer([ride('S3', '09:50', '11:11')], { to: { ...ERLANGEN, name: 'Fürth' } }));
  const line = (...items) => nextSaved(items, T('09:00')).connection.legs[0].line;
  assert.equal(line({ ...first, trouble: 'cancelled' }, second), 'S2');
  assert.equal(line({ ...first, gone: true }, second), 'S2');
  // (not another way: that this one does not run is what matters then)
  assert.equal(line({ ...first, gone: true }, other), 'S1');
  // (nor where none of them runs; and a missed change is said, not passed over)
  assert.equal(line({ ...first, gone: true }, { ...second, gone: true }), 'S1');
  assert.equal(line({ ...first, trouble: 'missed' }, second), 'S1');
});

test('the card has it from three hours before it leaves until it arrives', () => {
  assert.equal(SOON_S, 3 * 3600);
  const items = saved(answer([ride('S1', '12:00', '13:00', { late: 10 })]), answer([ride('S2', '18:00', '19:00')]));
  const has = (at) => onCard(items, at)?.connection.legs[0].line ?? null;
  // (as late as it is: 12:10)
  assert.deepEqual([has(T('09:10') - 1), has(T('09:10')), has(T('12:30')), has(T('13:10')), has(T('13:11')), has(T('15:00'))], [null, 'S1', 'S1', 'S1', null, 'S2']);
  assert.equal(onCard([], T('09:00')), null);
});

test('what is typed finds what is kept by the names of its ends: each word begins one of theirs, with and without umlauts', () => {
  const names = ['Nürnberg Plärrer', 'Rothenburg ob der Tauber'];
  for (const typed of ['roth', 'Nürnberg', 'nurnberg', 'nuernberg pl', 'plaerrer rothenburg', 'TAUBER', 'ob d']) assert.ok(namesMatch(typed, names), typed);
  for (const typed of ['', '  ', '-', 'erlangen', 'enburg', 'nürnberg erlangen']) assert.ok(!namesMatch(typed, names), typed);
  assert.ok(!namesMatch('x', []));
});
