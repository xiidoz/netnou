// The search for connections up to a time (#470, server/lib/journeys.js):
// those that are there by then, the ones before others, the last ones of a
// night, and where a missed change leaves nothing more that night. On small
// networks drawn in each test (network.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Journeys } from '../server/lib/journeys.js';
import { localClock } from '../server/lib/time.js';
import { at, live, network } from './network.js';

const LINE = { A: 49.40, B: 49.42, C: 49.44, D: 49.46 };
const clock = (epoch) => (epoch === null ? null : `${localClock(epoch).slice(0, 2)}:${localClock(epoch).slice(2)}`);
const time = (when) => (typeof when === 'string' ? at(when) : when);
const two = (n) => String(n).padStart(2, '0');

/** Buses of line 4 from A to B at these times, ten minutes on the way. */
const buses = (times, more = {}, line = '4', [from, to] = ['A', 'B']) => times.map((leaves) => {
  const [hh, mm] = leaves.split(':').map(Number);
  const arrives = hh * 60 + mm + 10;
  return [line, `${line}-${leaves}`, [`${from} ${leaves}`, `${to} ${two(Math.floor(arrives / 60))}:${two(arrives % 60)}`], more];
});

/** An answer in short: its connections as "08:00-08:10", and what else it says with its times by the clock. */
function asked(timetable, journeys, { from = 'A', to = 'B', since, arriveBy = null, before = null, change = 60, pace = 5, longest = 10, ...more }) {
  const answer = journeys.connections({ from: timetable.stopIndex.get(from), to: timetable.stopIndex.get(to), since: time(since), arriveBy: time(arriveBy), before: time(before), change, pace, longest, ...more });
  const short = (list) => list.map(({ departure, arrival }) => `${clock(departure)}-${clock(arrival)}`);
  return { ...answer, list: short(answer.connections), beside: short(answer.also), earlier: clock(answer.earlier), later: clock(answer.later) };
}

test('to be there by a time: the last three that are, in the order they leave; and where to ask for those before and after them', async () => {
  const timetable = await network({ stops: LINE, trips: buses(['06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00']) });
  const journeys = new Journeys(timetable);
  const answer = asked(timetable, journeys, { since: '05:30', arriveBy: '10:30' });
  assert.deepEqual([answer.list, answer.inTime], [['08:00-08:10', '09:00-09:10', '10:00-10:10'], true]);
  assert.deepEqual([answer.earlier, answer.later], ['08:00', '10:01']);
  // (by the minute: there at 10:10 is there by 10:10, whatever the seconds)
  assert.equal(asked(timetable, journeys, { since: '05:30', arriveBy: '10:10' }).list.at(-1), '10:00-10:10');
  assert.equal(asked(timetable, journeys, { since: '05:30', arriveBy: '10:09' }).list.at(-1), '09:00-09:10');
  // those before: up to five, that leave before then, none earlier than the time asked from
  const before = asked(timetable, journeys, { since: '06:30', arriveBy: '10:30', before: '08:00' });
  assert.deepEqual([before.list, before.earlier], [['07:00-07:10'], null]);
  // (the ones after are those a list from then on has)
  assert.deepEqual(asked(timetable, journeys, { since: at('10:01') }).list.slice(0, 2), ['11:00-11:10', '12:00-12:10']);
});

test('the ones before a list from a time on: the last five that leave before it', async () => {
  const timetable = await network({ stops: LINE, trips: buses(['05:00', '06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00']) });
  const journeys = new Journeys(timetable);
  const answer = asked(timetable, journeys, { since: '04:00', before: '11:00' });
  assert.deepEqual([answer.list, answer.earlier], [['06:00-06:10', '07:00-07:10', '08:00-08:10', '09:00-09:10', '10:00-10:10'], '06:00']);
  // (all there are, and then none earlier)
  const rest = asked(timetable, journeys, { since: '04:00', before: '06:00' });
  assert.deepEqual([rest.list, rest.earlier], [['05:00-05:10'], null]);
  assert.deepEqual(asked(timetable, journeys, { since: '04:00', before: '05:00' }).list, []);
});

test('where nothing is there in time, the next ones, and that they are not', async () => {
  const timetable = await network({ stops: LINE, trips: buses(['08:00', '09:00', '10:00']) });
  const journeys = new Journeys(timetable);
  const late = asked(timetable, journeys, { since: '08:20', arriveBy: '09:05' });
  assert.deepEqual([late.inTime, late.list.slice(0, 2), late.earlier], [false, ['09:00-09:10', '10:00-10:10'], null]);
  const next = asked(timetable, journeys, { since: '10:30', arriveBy: '+1 08:05' });
  assert.deepEqual([next.inTime, next.list[0]], [false, '08:00-08:10']);
});

test('none in time on a day further off: those from a day before the time on, and that there may be ones before them', async () => {
  // (only on Mondays; asked to be there on Wednesday at 07:00)
  const timetable = await network({ stops: LINE, trips: buses(['08:00', '09:00'], { service: 'MO' }) });
  const journeys = new Journeys(timetable);
  const answer = asked(timetable, journeys, { since: '05:00', arriveBy: '+2 07:00' });
  assert.deepEqual([answer.inTime, answer.list, answer.earlier], [false, [], '07:00']);
  assert.deepEqual(asked(timetable, journeys, { since: '05:00', arriveBy: '+2 07:00', before: '+1 07:00' }).list, ['08:00-08:10', '09:00-09:10']);
});

test('to be there by a time, one with a change more counts though one with fewer would be there soon after', async () => {
  // (the direct one at 08:00 is there at 09:05: 5 minutes later than the one with a change, which a list from 7:55 leaves out)
  const timetable = await network({
    stops: LINE,
    trips: [['D', 'direct', ['A 08:00', 'D 09:05']], ['4', 'a1', ['A 08:00', 'B 08:10']], ['9', 'b1', ['B 08:15', 'D 09:00']], ['D', 'early', ['A 06:00', 'D 07:05']]],
  });
  const journeys = new Journeys(timetable);
  assert.deepEqual(asked(timetable, journeys, { to: 'D', since: '07:55' }).list.slice(0, 1), ['08:00-09:05']);
  assert.deepEqual(asked(timetable, journeys, { to: 'D', since: '05:55', arriveBy: '09:00' }).list, ['06:00-07:05', '08:00-09:00']);
});

test('live data: to be there by a time counts when one arrives by the delays', async () => {
  const timetable = await network({ stops: LINE, trips: buses(['08:00', '08:30', '09:00']) });
  const journeys = new Journeys(timetable);
  const realtime = live(timetable, { '4-08:30': { delays: [300, 420] } });
  assert.equal(asked(timetable, journeys, { since: '07:00', arriveBy: '08:45' }).list.at(-1), '08:30-08:40');
  assert.equal(asked(timetable, journeys, { since: '07:00', arriveBy: '08:45', realtime }).list.at(-1), '08:00-08:10');
  assert.equal(asked(timetable, journeys, { since: '07:00', arriveBy: '08:47', realtime }).list.at(-1), '08:35-08:47');
});

test('beside those in time that begin with a walk, the ones without (#449)', async () => {
  // (T is 8 minutes from S)
  const timetable = await network({
    stops: { S: 49.40, T: 49.4045, G: 49.50 },
    trips: [...buses(['08:00', '09:00'], {}, '5', ['S', 'G']), ...buses(['08:20', '09:20'], {}, '4', ['T', 'G'])],
  });
  const journeys = new Journeys(timetable);
  const answer = asked(timetable, journeys, { from: 'S', to: 'G', since: '07:00', arriveBy: '09:40' });
  assert.deepEqual(answer.list, ['08:12-08:30', '09:00-09:10', '09:12-09:30']);
  // (who is not near T: the 8:00 one as well, of the last three there are without a walk)
  assert.deepEqual(answer.beside, ['08:00-08:10']);
  const near = asked(timetable, journeys, { from: 'S', to: 'G', since: '07:00', arriveBy: '08:40' });
  assert.deepEqual([near.list, near.beside], [['08:00-08:10', '08:12-08:30'], []]);
});

/** The same numbers in a row for the same seed (mulberry32). */
function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('over networks drawn by chance: the last one listed leaves as late as one can and be there in time, and none listed is one a later one is as good as', async () => {
  for (const seed of [1, 2, 3, 4]) {
    const chance = random(seed);
    const stops = { A: 49.40, B: 49.42, C: 49.44, D: 49.46, E: 49.48 };
    const names = Object.keys(stops);
    const trips = Array.from({ length: 40 }, (_, k) => {
      const count = 2 + Math.floor(chance() * 3);
      const way = [...names].sort(() => chance() - 0.5).slice(0, count);
      let minutes = 360 + Math.floor(chance() * 360);
      return [String(k % 9), `t${k}`, way.map((name) => {
        const call = `${name} ${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
        minutes += 4 + Math.floor(chance() * 25);
        return call;
      })];
    });
    const timetable = await network({ stops, trips });
    const journeys = new Journeys(timetable);
    const [from, to] = ['A', 'D'].map((id) => timetable.stopIndex.get(id));
    for (const by of ['08:00', '09:30', '11:00', '12:40']) {
      const question = { from, to, change: 60, pace: 5, longest: 10 };
      let latest = null;
      for (let t = at('05:55'); t <= at(by); t += 60) if (journeys.search({ ...question, since: t, arriveBy: at(by) + 59 }).length) latest = t;
      const answer = journeys.connections({ ...question, since: at('05:55'), arriveBy: at(by) });
      assert.equal(answer.inTime, latest !== null, `seed ${seed}, by ${by}`);
      if (latest === null) continue;
      const { connections } = answer;
      assert.equal(clock(connections.at(-1).departure), clock(latest), `seed ${seed}, by ${by}`);
      assert.ok(connections.length <= 3 && connections.every(({ arrival }) => arrival <= at(by) + 59));
      for (const [k, one] of connections.entries()) {
        assert.ok(!connections.some((other, i) => i !== k && other.departure >= one.departure && other.arrival <= one.arrival && other.changes <= one.changes), `seed ${seed}, by ${by}: ${k}`);
      }
    }
  }
});
