// The search for connections up to a time (#470, server/lib/journeys.js):
// those that are there by then, the ones before others, the last ones of a
// night, and where a missed change leaves nothing more that night. On small
// networks drawn in each test (network.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changesOf, Journeys } from '../server/lib/journeys.js';
import { answerOf } from '../server/lib/journeys-thread.js';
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
function asked(timetable, journeys, { from = 'A', to = 'B', since, arriveBy = null, before = null, night = null, change = 60, pace = 5, longest = 10, ...more }) {
  const answer = journeys.connections({ from: timetable.stopIndex.get(from), to: timetable.stopIndex.get(to), since: time(since), arriveBy: time(arriveBy), before: time(before), night, change, pace, longest, ...more });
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

const hourly = (from, to) => Array.from({ length: to - from + 1 }, (_, k) => `${two(from + k)}:00`);
const MON = '20261116';
const lastOf = ({ last }) => (last.until === undefined ? last.after === undefined ? last : { after: clock(last.after) } : { until: clock(last.until) });

test('the last ones of a night: before its longest pause, and when the next one leaves', async () => {
  const timetable = await network({ stops: LINE, trips: buses([...hourly(5, 23), '24:30']) });
  const journeys = new Journeys(timetable);
  const answer = asked(timetable, journeys, { since: '14:20', night: MON });
  assert.deepEqual([answer.list, lastOf(answer), answer.earlier, answer.later], [['22:00-22:10', '23:00-23:10', '00:30-00:40'], { until: '05:00' }, '22:00', '00:31']);
  // (asked after midnight, when it has not left yet: only those from then on)
  const late = asked(timetable, journeys, { since: '+1 00:10', night: MON });
  assert.deepEqual([late.list, late.earlier], [['00:30-00:40'], null]);
  // (of a night further off, as of tonight)
  assert.deepEqual(asked(timetable, journeys, { since: '14:20', night: '20261118' }).connections.at(-1).departure, at('+3 00:30'));
});

test('the last one of a night is there that night: one that waits on the way for the morning is a later one', async () => {
  // (from A to B every hour until 1:00, and on to C until 23:15 and from 5:15 on)
  const timetable = await network({
    stops: LINE,
    trips: [...buses([...hourly(5, 23), '24:00', '25:00'], {}, '4', ['A', 'B']), ...buses(hourly(5, 23).map((time) => time.replace(':00', ':15')), {}, 'S', ['B', 'C'])],
  });
  const journeys = new Journeys(timetable);
  const answer = asked(timetable, journeys, { to: 'C', since: '14:20', night: MON });
  assert.deepEqual([answer.list, lastOf(answer)], [['21:00-21:25', '22:00-22:25', '23:00-23:25'], { until: '05:00' }]);
  // (where the first train goes before the first bus, the last bus is one of those that wait for it: they arrive after 4:00)
  const early = await network({
    stops: LINE,
    trips: [...buses([...hourly(6, 23), '24:00', '25:00'], {}, '4', ['A', 'B']), ...buses(['04:50', ...hourly(6, 23).map((time) => time.replace(':00', ':15'))], {}, 'S', ['B', 'C'])],
  });
  const waits = asked(early, new Journeys(early), { to: 'C', since: '14:20', night: MON });
  assert.deepEqual([waits.list, lastOf(waits), waits.later], [['21:00-21:25', '22:00-22:25', '23:00-23:25'], { after: '04:00' }, '23:01']);
  assert.equal(asked(early, new Journeys(early), { to: 'C', since: at('23:01') }).list[0], '01:00-05:00');
  // (and so where the one that waits leaves only hours later)
  const later = await network({
    stops: LINE,
    trips: [...buses([...hourly(6, 23), '26:30'], {}, '4', ['A', 'B']), ...buses(['04:50', ...hourly(6, 23).map((time) => time.replace(':00', ':15'))], {}, 'S', ['B', 'C'])],
  });
  assert.deepEqual(lastOf(asked(later, new Journeys(later), { to: 'C', since: '14:20', night: MON })), { after: '04:00' });
});

test('the last one of a long way leaves in the afternoon to be there that night', async () => {
  // (three hours and a half on the way)
  const far = (leaves, k) => ['R', `R${k}`, [`A ${leaves}`, `D ${two(+leaves.slice(0, 2) + 3)}:30`]];
  const timetable = await network({ stops: LINE, trips: ['08:00', '14:00', '19:00', '22:00', '29:00'].map(far) });
  const answer = asked(timetable, new Journeys(timetable), { to: 'D', since: '10:00', night: MON });
  assert.deepEqual([answer.list, lastOf(answer)], [['14:00-17:30', '19:00-22:30', '22:00-01:30'], { until: '05:00' }]);
});

test('a night ends in the afternoon where nothing leaves later; a long pause at noon does not end one', async () => {
  const timetable = await network({ stops: LINE, trips: buses(['06:12', '07:12', '15:10', '18:10']) });
  const journeys = new Journeys(timetable);
  const answer = asked(timetable, journeys, { since: '05:00', night: MON });
  assert.deepEqual([answer.list, lastOf(answer)], [['07:12-07:22', '15:10-15:20', '18:10-18:20'], { until: '06:12' }]);
  // (none within a day after the last one of a Friday: then no time is said)
  assert.deepEqual(lastOf(asked(timetable, journeys, { since: '05:00', night: '20261120' })), { until: null });
  // (nothing goes on a Saturday)
  const none = asked(timetable, journeys, { since: '05:00', night: '20261121' });
  assert.deepEqual([none.list, lastOf(none)], [[], { until: null }]);
  // (nor on a Sunday, though the first one of the Monday is there at 5)
  const early = await network({ stops: LINE, trips: buses(['04:50', '18:10']) });
  assert.deepEqual([asked(early, new Journeys(early), { since: '05:00', night: '20261122' })].map(({ list, last }) => [list, last]), [[[], { until: null }]]);
});

test('the last one of a night has left: that it has, and those from now on', async () => {
  const timetable = await network({ stops: LINE, trips: buses([...hourly(5, 23), '24:30']) });
  const journeys = new Journeys(timetable);
  const gone = asked(timetable, journeys, { since: '+1 00:50', night: MON });
  assert.deepEqual([gone.last, gone.list[0]], [{ gone: true }, '05:00-05:10']);
  // (past the longest pause, but others still are there that night: the last of these, up to the morning)
  const goesOn = await network({ stops: LINE, trips: buses([...hourly(5, 21), '22:30', '25:10', '26:10', '27:10', '28:10', '28:50']) });
  for (const since of ['23:00', '23:45']) {
    const rest = asked(goesOn, new Journeys(goesOn), { since, night: MON });
    assert.deepEqual([rest.list, lastOf(rest), rest.earlier], [['03:10-03:20', '04:10-04:20', '04:50-05:00'], { after: '05:00' }, '03:10']);
  }
  assert.deepEqual(lastOf(asked(goesOn, new Journeys(goesOn), { since: '22:20', night: MON })), { until: '01:10' });
  // (one of two pauses is over: the last one is the one before the other)
  const two = await network({ stops: LINE, trips: buses([...hourly(5, 20), '23:50', '24:50']) });
  const later = asked(two, new Journeys(two), { since: '21:00', night: MON });
  assert.deepEqual([later.list, lastOf(later)], [['23:50-00:00', '00:50-01:00'], { until: '05:00' }]);
});

test('who starts from near a stop, with nothing there by a time or that night within the longest walk: beside the rest the last ones with a longer first walk (#449)', async () => {
  // (T is some 15 minutes from S, from where nothing goes to G; or one bus, too late)
  const stops = { S: 49.40, T: 49.4085, G: 49.60, X: 49.35 };
  const far = [...buses([...hourly(8, 23)].map((time) => time.replace(':00', ':30')), {}, '4', ['T', 'G']), ...buses(['12:00'], {}, 'X', ['S', 'X'])];
  const timetable = await network({ stops, trips: far });
  const ask = (of, more) => asked(of, new Journeys(of), { from: 'S', to: 'G', since: '07:00', ...more });
  const beside = ['17:15-17:40', '18:15-18:40', '19:15-19:40'];
  const arrive = ask(timetable, { arriveBy: '20:00' });
  assert.deepEqual([arrive.list, arrive.beside], [[], beside]);
  const night = ask(timetable, { night: MON });
  assert.deepEqual([night.list, night.beside, lastOf(night), night.later, night.earlier], [[], ['21:15-21:40', '22:15-22:40', '23:15-23:40'], { until: '08:15' }, null, null]);
  // (who is at S: what S has, as they are not near T)
  const own = await network({ stops, trips: [...far, ...buses(['21:00'], {}, '5', ['S', 'G'])] });
  const both = ask(own, { arriveBy: '20:00' });
  assert.deepEqual([both.list, both.inTime, both.beside], [['21:00-21:10'], false, beside]);
  // (with a walk as long as one can set there is none longer; and all of them have left)
  assert.deepEqual(ask(timetable, { arriveBy: '20:00', longest: 30 }).list, beside);
  const gone = ask(timetable, { since: '23:50', night: MON });
  assert.deepEqual([gone.last, gone.list, gone.beside[0]], [{ gone: true }, [], '08:15-08:40']);
});

test('a night with no pause of over two hours has no last one: those from midnight on, or from now', async () => {
  const timetable = await network({ stops: LINE, trips: buses([...hourly(5, 23), '24:40', '26:30', '28:20']) });
  const journeys = new Journeys(timetable);
  const all = asked(timetable, journeys, { since: '14:20', night: MON });
  assert.deepEqual([all.last, all.list.slice(0, 3), all.earlier], [{ allNight: true }, ['00:40-00:50', '02:30-02:40', '04:20-04:30'], '00:00']);
  const now = asked(timetable, journeys, { since: '+1 01:00', night: MON });
  assert.deepEqual([now.last, now.list[0], now.earlier], [{ allNight: true }, '02:30-02:40', null]);
});

/** What missing a change leaves: "until 04:45, there 04:55", "nothing", "there 05:25" where something goes that night but is there no sooner, or "-" for something that night. */
const leaves = (stranded) => (!stranded ? '-' : stranded.until === null ? 'nothing' : [stranded.until && `until ${clock(stranded.until)}`, `there ${clock(stranded.arrival)}`].filter(Boolean).join(', '));
/** The same for each change of each connection of an answer. */
const missed = ({ connections }) => connections.map(({ legs }) => legs.flatMap(({ ride }, k) => (k && ride ? [leaves(ride.stranded)] : [])).join(' '));

test('where a missed change leaves nothing more that night, it says until when; and only there', async () => {
  // (from A to B the bus 4, and on to C the train S: its last one at 23:15)
  const timetable = await network({
    stops: LINE,
    trips: [...buses(['21:00', '22:00', '23:00'], {}, '4', ['A', 'B']), ...buses(['21:15', '22:15', '23:15', '04:45'], {}, 'S', ['B', 'C'])],
  });
  const journeys = new Journeys(timetable);
  const answer = asked(timetable, journeys, { to: 'C', since: '20:50' });
  assert.deepEqual([answer.list.slice(0, 3), missed(answer).slice(0, 3)], [['21:00-21:25', '22:00-22:25', '23:00-23:25'], ['-', '-', 'until 04:45, there 04:55']]);
  // (a direct one has nothing to miss)
  assert.deepEqual(missed(asked(timetable, journeys, { from: 'B', to: 'C', since: '22:50' }))[0], '');
  // (and so where one asks for the last one, or to be there by a time)
  assert.deepEqual(missed(asked(timetable, journeys, { to: 'C', since: '20:50', night: MON })), ['-', '-', 'until 04:45, there 04:55']);
  assert.deepEqual(missed(asked(timetable, journeys, { to: 'C', since: '20:50', arriveBy: '23:30' })), ['-', '-', 'until 04:45, there 04:55']);
});

test('a missed change: any other way that night counts, with less time to change and a longer walk than the rider has set', async () => {
  const last = [...buses(['23:00'], {}, '4', ['A', 'B']), ...buses(['23:15'], {}, 'S', ['B', 'C']), ...buses(['05:00'], {}, 'S', ['B', 'C'])];
  const strands = async (stops, more) => {
    const timetable = await network({ stops: { ...LINE, ...stops }, trips: [...last, ...more] });
    return missed(asked(timetable, new Journeys(timetable), { to: 'C', since: '22:50', change: 300, longest: 5 }))[0];
  };
  assert.equal(await strands({}, []), 'until 05:00, there 05:10');
  // (a night bus the same way, two hours after at the most)
  assert.equal(await strands({}, buses(['25:10'], {}, 'N1', ['B', 'C'])), '-');
  assert.equal(await strands({}, buses(['26:30'], {}, 'N1', ['B', 'C'])), 'until 02:30, there 02:40');
  // (by a stop on the way, with two minutes to change there)
  assert.equal(await strands({}, [...buses(['23:40'], {}, 'N1', ['B', 'D']), ...buses(['23:52'], {}, 'N2', ['D', 'C'])]), '-');
  // (from a stop some 20 minutes away on foot)
  assert.equal(await strands({ E: 49.4320 }, buses(['23:58'], {}, 'N1', ['E', 'C'])), '-');
  // (from a stop that one walks from: where one got off counts as well)
  const walks = await network({
    stops: { ...LINE, P: 49.4236 },
    trips: [...buses(['23:00'], {}, '4', ['A', 'B']), ...buses(['23:25', '29:00'], {}, 'S', ['P', 'C']), ...buses(['23:40'], {}, 'N1', ['B', 'C'])],
  });
  assert.equal(missed(asked(walks, new Journeys(walks), { to: 'C', since: '22:50' }))[0], '-');
});

test('"nothing until" counts a slower one with fewer changes that leaves sooner in the morning', async () => {
  // (from B at 5:00 straight to C, there at 6:00; or at 5:20 by D, there at 5:50)
  const timetable = await network({
    stops: LINE,
    trips: [...buses(['23:00'], {}, '4', ['A', 'B']), ...buses(['23:15'], {}, 'S', ['B', 'C']), ['S', 'slow', ['B 29:00', 'C 30:00']], ...buses(['29:20'], {}, '7', ['B', 'D']), ...buses(['29:40'], {}, '8', ['D', 'C'])],
  });
  assert.equal(missed(asked(timetable, new Journeys(timetable), { to: 'C', since: '22:50' }))[0], 'until 05:00, there 05:50');
});

test('when one is there after a missed change is by what the rider has set, as the next connection the page then lists; where that has none, by any other way', async () => {
  const last = [...buses(['23:00'], {}, '4', ['A', 'B']), ...buses(['23:15'], {}, 'S', ['B', 'C'])];
  const strands = async (stops, more, set) => {
    const timetable = await network({ stops: { ...LINE, ...stops }, trips: [...last, ...more] });
    return missed(asked(timetable, new Journeys(timetable), { to: 'C', since: '22:50', ...set }))[0];
  };
  // (E is some 20 minutes from B on foot, with a bus an hour before the one from B itself)
  const [E, sooner] = [{ E: 49.4320 }, [...buses(['29:00'], {}, '6', ['E', 'C']), ...buses(['30:00'], {}, 'S', ['B', 'C'])]];
  assert.equal(await strands(E, sooner, { longest: 10 }), 'until 05:00, there 06:10');
  assert.equal(await strands(E, sooner, { longest: 30 }), 'until 05:00, there 05:10');
  // (a change in D of two minutes, or half an hour later)
  const tight = [...buses(['29:00'], {}, '7', ['B', 'D']), ...buses(['29:12', '29:42'], {}, '8', ['D', 'C'])];
  assert.equal(await strands({}, tight, { change: 300 }), 'until 05:00, there 05:52');
  assert.equal(await strands({}, tight, { change: 60 }), 'until 05:00, there 05:22');
  // (one that leaves that night still and waits for the morning, with a walk no rider with these minutes would be sent on)
  const night = [...buses(['23:58'], {}, 'N1', ['E', 'D']), ...buses(['28:50'], {}, '7', ['D', 'C']), ...buses(['30:00'], {}, 'S', ['B', 'C'])];
  assert.equal(await strands(E, night, { longest: 10 }), 'there 06:10');
  assert.equal(await strands(E, night, { longest: 30 }), 'there 05:00');
  // (none at all within a day with what is set)
  assert.equal(await strands(E, buses(['29:00'], {}, '6', ['E', 'C']), { longest: 10 }), 'until 05:00, there 05:10');
});

test('a missed change after which something still leaves, but waits on the way for the morning: when one is there', async () => {
  // (from B still a night bus to D at 23:40, and from D the first one at 5:15; from B itself only at 6:00)
  const timetable = await network({
    stops: LINE,
    trips: [...buses(['23:00'], {}, '4', ['A', 'B']), ...buses(['23:15', '30:00'], {}, 'S', ['B', 'C']), ...buses(['23:40'], {}, 'N1', ['B', 'D']), ...buses(['29:15'], {}, '7', ['D', 'C'])],
  });
  assert.equal(missed(asked(timetable, new Journeys(timetable), { to: 'C', since: '22:50' }))[0], 'there 05:25');
  // (nor is the bus at 1:40 one to wait for)
  const late = await network({
    stops: LINE,
    trips: [...buses(['23:00'], {}, '4', ['A', 'B']), ...buses(['23:15', '30:00'], {}, 'S', ['B', 'C']), ...buses(['25:40'], {}, 'N1', ['B', 'D']), ...buses(['29:15'], {}, '7', ['D', 'C'])],
  });
  assert.equal(missed(asked(late, new Journeys(late), { to: 'C', since: '22:50' }))[0], 'there 05:25');
});

test('a missed change where one can walk the rest leaves nobody; nor does one before a long pause of the day', async () => {
  // (E is some 15 minutes from B)
  const near = await network({ stops: { ...LINE, E: 49.4290 }, trips: [...buses(['23:00'], {}, '4', ['A', 'B']), ...buses(['23:15', '29:00'], {}, 'S', ['B', 'E'])] });
  assert.equal(missed(asked(near, new Journeys(near), { to: 'E', since: '22:50' }))[0], '-');
  // (nor where that walk is longer than the one all the way from the start: G is 19 minutes from S, and 25 from M)
  const back = await network({ stops: { S: 49.40, G: 49.4107, M: 49.4247 }, trips: [...buses(['23:00'], {}, '4', ['S', 'M']), ...buses(['23:15', '29:00'], {}, '5', ['M', 'G'])] });
  const home = asked(back, new Journeys(back), { from: 'S', to: 'G', since: '22:50' });
  assert.deepEqual([home.list[0], missed(home)[0]], ['23:00-23:25', '-']);
  const noon = await network({ stops: LINE, trips: [...buses(['09:00', '17:30'], {}, '4', ['A', 'B']), ...buses(['09:15', '13:15', '17:45'], {}, 'S', ['B', 'C'])] });
  assert.deepEqual(missed(asked(noon, new Journeys(noon), { to: 'C', since: '08:50' })).slice(0, 2), ['-', 'until 09:15, there 09:25']);
  // (the last one of a Friday: nothing within a day; but on the last day of the timetable nobody knows what goes after midnight)
  assert.equal(missed(asked(noon, new Journeys(noon), { to: 'C', since: '+4 17:00' }))[0], 'nothing');
  assert.equal(missed(asked(noon, new Journeys(noon), { to: 'C', since: '+18 17:00' }))[0], '-');
});

test('live data: a missed change counts from when the train really leaves, and a cancelled next one does not go', async () => {
  const timetable = await network({
    stops: LINE,
    trips: [...buses(['22:00'], {}, '4', ['A', 'B']), ...buses(['22:15', '23:15', '29:00'], {}, 'S', ['B', 'C'])],
  });
  const journeys = new Journeys(timetable);
  const answer = (trips) => missed(asked(timetable, journeys, { to: 'C', since: '21:50', realtime: trips && live(timetable, trips) }))[0];
  assert.equal(answer(null), '-');
  assert.equal(answer({ 'S-23:15': { cancelled: true } }), 'until 05:00, there 05:10');
});

test('of one connection as it is open: what missing each of its changes leaves', async () => {
  const timetable = await network({ stops: LINE, trips: [...buses(['23:00'], {}, '4', ['A', 'B']), ...buses(['23:15', '29:00'], {}, 'S', ['B', 'C'])] });
  const journeys = new Journeys(timetable);
  const [a, b, c] = ['A', 'B', 'C'].map((id) => timetable.stopIndex.get(id));
  const change = { from: b, off: b, since: at('23:00'), arrived: at('23:10'), dep: at('23:15'), arrival: at('23:25') };
  assert.deepEqual(journeys.missed({ from: a, to: c, change: 60, pace: 5, longest: 10, changes: [change, { ...change, dep: at('+1 05:00'), arrival: at('+1 05:10') }] }), [{ until: at('+1 05:00'), arrival: at('+1 05:10') }, null]);
});

test('an answer says at the ride one changes to what missing it leaves, and what comes before and after its connections', async () => {
  const timetable = await network({ stops: LINE, trips: [...buses(['22:00', '23:00'], {}, '4', ['A', 'B']), ...buses(['22:15', '23:15', '29:00'], {}, 'S', ['B', 'C'])] });
  const journeys = new Journeys(timetable);
  const found = asked(timetable, journeys, { to: 'C', since: '21:50', night: MON });
  const answer = answerOf(timetable, journeys.connections({ from: timetable.stopIndex.get('A'), to: timetable.stopIndex.get('C'), since: at('21:50'), change: 60, pace: 5, longest: 10, night: MON }), at('21:50'));
  assert.deepEqual(answer.connections.map(({ legs }) => legs.map(({ stranded }) => stranded)), [[undefined, undefined], [undefined, { until: at('+1 05:00'), arrival: at('+1 05:10') }]]);
  assert.deepEqual([answer.earlier, answer.last, 'inTime' in answer], [null, { until: at('+1 22:00') }, false]);
  // (the changes of a connection, as missed() takes them)
  const [b] = ['B'].map((id) => timetable.stopIndex.get(id));
  assert.deepEqual(changesOf(timetable, found.connections[1]).map(({ ride, change }) => [ride.t, change]), [
    [timetable.tripIndex.get('S-23:15'), { from: b, off: b, since: at('23:00'), arrived: at('23:10'), dep: at('23:15'), arrival: at('23:25') }],
  ]);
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
