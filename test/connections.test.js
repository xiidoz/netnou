// The list of the connections from a stop to another (#430; public/panel.js):
// which rides one only catches because they are late, what stays of a list
// that is asked for again, and how its rows show and say a connection.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LANGUAGES, t as translate } from '../public/i18n.js';
import ar from '../public/locales/ar.js';
import de from '../public/locales/de.js';
import en from '../public/locales/en.js';
import { appendConnections, caughtOnlyLate, connectionHead, connectionInShort, connectionMessage, connectionOver, connectionsShown, connectionTimeline, connectionTitle, connectionWay, estimated, fromHome, fromPlace, homeStart, journeyLists, journeysBoard, journeysBoardHead, journeysHead, keepMissed, mergeConnections, outOfReach, prependConnections, renewEarlier, renewConnections, ridesAsked, startFrom, toHtml, tripsAsked, walksAsked, whereBand, wholeWay } from '../public/panel.js';

const T = (hhmm, day = 16) => Date.parse(`2026-11-${day}T${hhmm}:00Z`) / 1000;
/** A ride: line, kind, from – to as planned, with the delays in minutes (null: none reported) where it is late. */
const ride = (line, mode, dep, arr, { late = 0, lateThere = late, day = 16, arrDay = day, ...more } = {}) => ({
  kind: 'ride', trip: `${line}-${dep}`, line, mode, to: 'Ziel',
  from: { station: `s-${line}`, name: 'Ab', platform: '', dep: T(dep, day), depDelay: late === null ? null : late * 60 },
  until: { station: `u-${line}`, name: 'An', platform: '', arr: T(arr, arrDay), arrDelay: lateThere === null ? null : lateThere * 60 },
  change: null, rideOn: false, ...more,
});
const walk = (minutes, metres = minutes * 80) => ({ kind: 'walk', from: { station: 'a', name: 'A' }, to: { station: 'b', name: 'B' }, metres, minutes });
/** A connection as api/journeys has it, its times those of its legs. */
function connection(...legs) {
  const rides = legs.filter((leg) => leg.kind === 'ride');
  const [first, last] = [rides[0], rides.at(-1)];
  const before = legs[0].kind === 'walk' ? legs[0].minutes : 0;
  const after = legs.at(-1).kind === 'walk' ? legs.at(-1).minutes : 0;
  return { departure: first.from.dep + (first.from.depDelay ?? 0) - before * 60, arrival: last.until.arr + (last.until.arrDelay ?? 0) + after * 60, changes: rides.filter((leg) => !leg.rideOn).length - 1, legs };
}
// Plärrer to Erlangen on the saved Monday at 13:37: bus 10 and a minute's walk to the S1, which is 8 minutes late
const BUS_THEN_S1 = connection(ride('10', 'bus', '13:47', '13:49', { twoKinds: true }), walk(1, 15), ride('S1', 'suburban', '13:43', '14:07', { late: 8 }));
const WALK_THEN_S1 = connection(walk(10, 790), ride('S1', 'suburban', '14:02', '14:26'));
const DIRECT = connection(ride('RE 29', 'regional', '14:10', '14:25', { late: null }));

const answer = (connections, more = {}) => ({ now: T('13:37'), from: { id: '1', name: 'Nürnberg Plärrer', town: 'Nürnberg', path: 'stop/a' }, to: { id: '2', name: 'Erlangen', town: 'Erlangen', path: 'stop/b' }, path: 'stop/a/to/b', connections, walk: null, later: T('14:11'), ...more });
const words = (texts, lang) => ({ t: (key, params) => translate(key, params, texts), lang });
const drawing = (more = {}) => ({ ...words(en, 'en'), time: (at) => new Date(at * 1000).toISOString().slice(11, 16), day: (at) => new Date(at * 1000).toISOString().slice(0, 10), dayAhead: (at, now) => (Math.floor(at / 86_400) - Math.floor(now / 86_400) === 1 ? 'tomorrow' : `on the ${new Date(at * 1000).getUTCDate()}`), dayNear: (at, now) => [null, 'tomorrow', `the ${new Date(at * 1000).getUTCDate()}`][Math.min(2, Math.floor(at / 86_400) - Math.floor(now / 86_400))], night: (at) => new Date((at - 5 * 3600) * 1000).toISOString().slice(0, 10), nightNear: (night, now) => (night === new Date((now - 5 * 3600) * 1000).toISOString().slice(0, 10) ? 'tonight' : `night of the ${night}`), whenWas: (at, now) => `${Math.floor(at / 86_400) < Math.floor(now / 86_400) ? 'yesterday, ' : ''}${new Date(at * 1000).toISOString().slice(11, 16)}`, dayDate: (at) => `Mon ${new Date(at * 1000).getUTCDate()} Nov`, list: (all) => all.join(' and '), now: T('13:37'), live: true, change: 1, walk: 10, ...more });
const html = (nodes) => [nodes].flat().map(toHtml).join('');

test('a ride caught only because it is late: without its delay there would be less than a minute to change to it', () => {
  // (bus 10 arrives at 13:49, a minute's walk and one to change: 13:51, the S1 was planned for 13:43)
  assert.deepEqual([...caughtOnlyLate(BUS_THEN_S1)], [2]);
  // (on time at 14:02, there at 14:02 on foot)
  assert.deepEqual([...caughtOnlyLate(WALK_THEN_S1, T('13:37'))], []);
  // (a walk at the start may begin at once: at 13:37 it gets there at 13:47, after 13:43, and needs the delay; at 13:33 it
  // does not, though the list says to go at 13:41, for the train as late as it is)
  const onFoot = connection(walk(10), ride('S1', 'suburban', '13:43', '14:07', { late: 8 }));
  assert.deepEqual([[...caughtOnlyLate(onFoot, T('13:37'))], [...caughtOnlyLate(onFoot, T('13:33') + 40)], [...caughtOnlyLate(onFoot, T('13:34'))]], [[1], [], [1]]);
  // (in at 13:40: planned for a minute later it is caught without its delay as well, planned for that very minute only with it)
  const late = (dep, ...between) => [...caughtOnlyLate(connection(ride('U1', 'subway', '13:38', '13:40'), ...between, ride('S1', 'suburban', dep, '14:07', { late: 8 })))];
  assert.deepEqual([late('13:43'), late('13:41'), late('13:40'), late('13:39')], [[], [], [1], [1]]);
  // (the same after a walk of 2 minutes: there at 13:42)
  assert.deepEqual([late('13:43', walk(2)), late('13:42', walk(2))], [[], [2]]);
  // (the ride before late as well: by when it is expected in, not when planned)
  assert.deepEqual([...caughtOnlyLate(connection(ride('U1', 'subway', '13:38', '13:40', { late: 5 }), ride('S1', 'suburban', '13:43', '14:07', { late: 8 })))], [1]);
  // (the first ride waits for nobody, and the vehicle one stays in goes with one)
  assert.deepEqual([...caughtOnlyLate(connection(ride('S1', 'suburban', '13:43', '14:00', { late: 8 }), ride('S2', 'suburban', '14:01', '14:20', { late: 8, rideOn: true })))], []);
  // (and never one that is not late itself: a connection that is open keeps its rides as the first gets later)
  const onTime = (delay) => connection(ride('U1', 'subway', '13:38', '13:40', { late: 3 }), ride('ICE 28', 'longdistance', '13:43', '14:07', { late: delay }));
  assert.deepEqual([0, null, -1, 1].map((delay) => [...caughtOnlyLate(onTime(delay))]), [[], [], [], [1]]);
});

test('a ride that would be caught without its delay has no sign, however many minutes to change the rider wants', () => {
  // (in at 13:50, the S1 planned for 13:53 and 5 minutes late: 3 minutes without the delay, 8 with it)
  const needed = (dep, change) => {
    const one = connection(legOf('U1', 'subway', 'A', '13:40', 'B', '13:50'), legOf('S1', 'suburban', 'B', dep, 'C', '14:20', { late: 5, change: 8 }));
    const context = drawing({ change });
    return [html(journeyLists(answer([one]), context)), html(connectionHead(opened(one), context)), html(connectionTimeline(opened(one), context))].map((part) => /class="icon (rail-)?sign/.test(part));
  };
  assert.deepEqual([1, 5].map((change) => needed('13:53', change)), [[false, false, false], [false, false, false]]);
  assert.deepEqual([1, 5].map((change) => needed('13:50', change)), [[true, true, true], [true, true, true]]);
});

test('a list asked for again keeps the later ones shown before, none twice and none missing between', () => {
  const at = (hhmm) => connection(ride('U1', 'subway', hhmm, '15:00'));
  const [a, b, c, d, e] = ['13:40', '13:50', '14:00', '14:10', '14:20'].map(at);
  const first = answer([a, b], { later: T('13:51') });
  const more = appendConnections(first, answer([c, d], { later: T('14:11') }));
  assert.deepEqual([more.connections, more.later], [[a, b, c, d], T('14:11')]);
  // (once more the same page, as after a tap too many: nothing twice)
  assert.deepEqual(appendConnections(more, answer([d, e], { later: T('14:21') })).connections, [a, b, c, d, e]);
  // (a while later: 13:40 has gone, the new answer reaches to 14:00, the later ones stay after it)
  const again = mergeConnections(more, answer([b, c], { later: T('14:01') }));
  assert.deepEqual([again.connections, again.later], [[b, c, d], T('14:11')]);
  // (one in both, now late: as the new answer has it, once)
  const late = connection(ride('U1', 'subway', '14:00', '15:00', { late: 3 }));
  assert.deepEqual(mergeConnections(more, answer([b, late], { later: T('14:01') })).connections, [b, late, d]);
  // (it reaches further than what was shown, or there are no more in the 24 hours: the new answer alone)
  assert.deepEqual(mergeConnections(first, answer([b, c], { later: T('14:01') })).later, T('14:01'));
  assert.deepEqual(mergeConnections(more, answer([b], { later: null })), answer([b], { later: null }));
  assert.deepEqual(mergeConnections(null, first), first);
});

test('the connections of a board after the next ones, asked for again from one of them on, take the place of those held from there to where the answer ends (#438)', () => {
  const at = (hhmm, more) => connection(ride('U1', 'subway', hhmm, '15:00', more));
  const [a, b, c, d, e, f] = ['13:40', '13:50', '14:00', '14:10', '14:20', '14:30'].map((hhmm) => at(hhmm));
  const held = answer([a, b, c, d, f], { also: [at('14:01'), at('14:31')], later: T('14:31') });
  // (14:00 runs late now, 14:10 is cancelled, 14:20 is new; before and after that all stays)
  const late = at('14:00', { late: 5 });
  const again = renewConnections(held, answer([late, e], { also: [at('14:02')], later: T('14:21') }), c.departure);
  assert.deepEqual([again.connections, again.later], [[a, b, late, e, f], T('14:31')]);
  assert.deepEqual(again.also.map(({ departure }) => departure), ['14:02', '14:31'].map((hhmm) => at(hhmm).departure));
  // (late enough to leave after those that follow: once, where it is now)
  const after = at('14:10', { late: 25 });
  assert.deepEqual(renewConnections(held, answer([c, after], { later: T('14:36') }), c.departure).connections, [a, b, c, after]);
  assert.deepEqual(renewConnections(held, answer([b, c, d], { later: T('14:11') }), c.departure).connections, [a, b, c, d, f]);
  // (after the last of them: they are more, and one can go on from where they end)
  const more = renewConnections(answer([a, b], { later: T('13:51') }), answer([c, d], { later: T('14:11') }), T('13:51'));
  assert.deepEqual([more.connections, more.later], [[a, b, c, d], T('14:11')]);
  // (none after it any more: what was held goes)
  // (and the other way round: the ones before one of them, up to there, where a board ends with the one that matters, #470)
  const back = { ...held, earlier: a.departure };
  const renewed = renewEarlier(back, answer([b, late], { also: [at('13:52')], earlier: T('13:45') }), d.departure);
  assert.deepEqual([renewed.connections, renewed.earlier, renewed.widened, renewed.since, renewed.later], [[a, b, late, d, f], a.departure, true, null, held.later]);
  assert.deepEqual(renewed.also.map(({ departure }) => departure), ['13:52', '14:31'].map((hhmm) => at(hhmm).departure));
  const first = renewEarlier(back, answer([b], { earlier: null }), c.departure);
  assert.deepEqual([first.connections, first.earlier], [[b, c, d, f], null]);
  const last = renewConnections(held, answer([c], { later: null }), c.departure);
  assert.deepEqual([last.connections, last.also, last.later], [[a, b, c], [], null]);
  // (held to the end of the 24 hours, which has moved on)
  assert.equal(renewConnections(answer([a, b], { later: null }), answer([b, c], { later: T('14:01') }), b.departure).later, T('14:01'));
});

// The later ones stay in the list as they came (#430): where the server had no
// realtime data yet, they say nothing of a delay, also once the others do (#462).
test('later connections given without realtime data have no question mark in a list given with them', () => {
  const [a, b, c, d] = ['13:40', '13:50', '14:00', '14:10'].map((hhmm) => connection(ride('U1', 'subway', hhmm, '15:00', { late: null })));
  const without = { realtimeAt: null };
  const live = { realtimeAt: T('13:36') };
  const marks = (data) => html(journeyLists(data, drawing())).split('class="row journey"').slice(1).map((row) => row.includes('>?<'));
  assert.deepEqual(marks(answer([a, b], live)), [true, true]);
  const more = appendConnections(answer([a, b], { ...without, later: T('13:51') }), answer([c, d], { ...without, later: T('14:11') }));
  const again = mergeConnections(more, answer([a, b], { ...live, later: T('13:51') }));
  assert.deepEqual([again.connections.length, again.realtimeAt, marks(again)], [4, T('13:36'), [true, true, false, false]]);
  // (and so for as long as they are those that came then; one the new answer has as well is that answer's)
  assert.deepEqual(marks(mergeConnections(again, answer([a, b], { ...live, later: T('13:51') }))), [true, true, false, false]);
  assert.deepEqual(marks(mergeConnections(again, answer([a, b, c], { ...live, later: T('14:01') }))), [true, true, true, false]);
  // (asked for with realtime data, they have it as the others)
  assert.deepEqual(marks(appendConnections(answer([a, b], live), answer([c], live))), [true, true, true]);
});

// A board asks for those after the next ones by itself (#438).
test('a board has no question mark on the connections it was given without realtime data either, until it is given them anew with some', () => {
  const [a, b, c, d] = ['13:40', '13:50', '14:00', '14:10'].map((hhmm) => connection(ride('U1', 'subway', hhmm, '15:00', { late: null })));
  const [without, live] = [{ realtimeAt: null }, { realtimeAt: T('13:36') }];
  const marks = (data) => html(journeysBoard(data, drawing())).split('class="conn"').slice(1).map((row) => row.includes('>?<'));
  const board = renewConnections(answer([a, b], { ...live, later: T('13:51') }), answer([c, d], { ...without, later: T('14:11') }), T('13:51'));
  assert.deepEqual(marks(board), [true, true, false, false]);
  // (with the walk from home before each)
  assert.deepEqual(marks(fromHome(board, 2)), [true, true, false, false]);
  assert.deepEqual(marks(renewConnections(board, answer([c, d], { ...live, later: T('14:11') }), T('13:51'))), [true, true, true, true]);
});

test('what an answer has beside its connections goes along with them, and is not listed as one of them (#449)', () => {
  const at = (hhmm, line = 'U1') => connection(ride(line, 'subway', hhmm, '15:00'));
  const [a, b, c, d] = ['13:40', '13:50', '14:00', '14:10'].map((hhmm) => at(hhmm));
  const [p, q, r] = ['13:41', '14:01', '14:11'].map((hhmm) => at(hhmm, 'B'));
  const first = answer([a, b], { also: [p], later: T('13:51') });
  const more = appendConnections(first, answer([c, d], { also: [q, r, c], later: T('14:12') }));
  assert.deepEqual([more.connections, more.also], [[a, b, c, d], [p, q, r]]);
  // (13:40 and 13:41 have left; the new answer reaches to 14:00)
  const again = mergeConnections(more, answer([b, c], { also: [], later: T('14:01') }));
  assert.deepEqual([again.connections, again.also], [[b, c, d], [q, r]]);
  // (one that the new answer has among its connections is not there twice)
  assert.deepEqual(mergeConnections(more, answer([b, q], { also: [], later: T('14:01') })).also, [r]);
  // (an answer kept from before there were any)
  assert.deepEqual(appendConnections(answer([a]), answer([b])).also, []);
  assert.equal(html(journeyLists(first, drawing())), html(journeyLists(answer([a, b], { later: T('13:51') }), drawing())));
});

test('a connection goes half a minute after it has left, by the minute it is shown to leave in', () => {
  const data = answer([BUS_THEN_S1, WALK_THEN_S1]);
  assert.equal(connectionsShown(data, T('13:47') + 30).length, 2);
  assert.deepEqual(connectionsShown(data, T('13:47') + 31), [WALK_THEN_S1]);
  // (one on foot when the walk begins, 13:52)
  assert.deepEqual(connectionsShown(data, T('13:52') + 31), []);
});

test('a connection\'s row: the way with the delays as flags and the sign, the times with how long and how many changes, and in how many minutes it leaves', () => {
  const out = html(journeyLists(answer([BUS_THEN_S1]), drawing()));
  assert.ok(out.startsWith('<ul class="rows journeys"><li><button type="button" class="row journey"'), out.slice(0, 200));
  // (each arrow with what follows it, so that none is left at the end of a line)
  assert.match(out, /<span class="step"><svg class="icon then"[^>]*><path[^>]*><\/path><\/svg><span class="walk">/);
  const way = '<span class="way" aria-hidden="true"><span class="step"><span class="ride"><span class="badge" data-mode="bus"><span aria-hidden="true">Bus 10</span><span class="spoken">bus 10</span></span></span>';
  assert.ok(out.includes(way), out);
  assert.match(out, /<span class="walk"><svg class="icon"[^>]*><path d="[^"]+"><\/path><\/svg>1 min<\/span>/);
  assert.match(out, /<span class="badge" data-mode="suburban">S1<\/span><span class="flag" data-delay="severe">\+8<\/span><\/span><svg class="icon sign"[^>]*data-said="you only make it because of the delay"/);
  assert.ok(out.includes('<span class="when" aria-hidden="true">13:47 – 14:15 · 28 min · 1 change</span>'), out);
  assert.ok(out.includes('<span class="minutes" aria-hidden="true"><span class="in">in </span>10 min</span>'), out);
  // (said as one sentence, without shortenings)
  assert.ok(out.includes('<span class="spoken">Bus 10, then 1 minute&#39;s walk, then S1 running 8 minutes late, you only make it because of the delay. Leaves 13:47, arrives 14:15, 28 minutes, 1 change. In 10 minutes.</span>'), out);
  // (in German, as approved)
  const german = html(journeyLists(answer([BUS_THEN_S1]), drawing(words(de, 'de'))));
  assert.ok(german.includes('13:47 – 14:15 · 28 min · 1 Umstieg'), german);
  assert.ok(german.includes('Bus 10, dann 1 Minute zu Fuß, dann S1 mit 8 Minuten Verspätung, nur wegen der Verspätung zu schaffen. Ab 13:47, an 14:15, 28 Minuten, 1 Umstieg. In 10 Minuten.'), german);
});

test('without a delay reported a question mark while others have one, on time and early as they are; direct, now, and beyond the hour no minutes', () => {
  const live = html(journeyLists(answer([DIRECT]), drawing()));
  assert.ok(live.includes('<span class="flag" data-delay="none">?</span>'), live);
  // (one of two digits or more takes more room)
  assert.match(html(journeysBoard(answer([connection(ride('S1', 'suburban', '14:10', '14:25', { late: 12 }))]), drawing())), /<span class="flag wide" data-delay="severe">\+12<\/span>/);
  assert.ok(live.includes('RE 29, no delay reported. Leaves 14:10, arrives 14:25, 15 minutes, direct. In 33 minutes.'), live);
  assert.ok(!html(journeyLists(answer([DIRECT]), drawing({ live: false }))).includes('flag'));
  assert.ok(html(journeyLists(answer([connection(ride('U1', 'subway', '13:50', '13:58', { late: -2 }))]), drawing())).includes('U1 running 2 minutes early.'));
  const now = html(journeyLists(answer([DIRECT]), drawing({ now: T('14:10') + 20 })));
  assert.ok(now.includes('<span class="minutes" aria-hidden="true">now</span>'), now);
  const far = html(journeyLists(answer([DIRECT]), drawing({ now: T('13:09') })));
  assert.ok(far.includes('<span class="minutes" aria-hidden="true"></span>'), far);
  assert.ok(far.includes('15 minutes, direct.</span>'), far);
});

test('how long a connection takes: by the minutes shown, over an hour in hours, over midnight as well; those of tomorrow under a heading', () => {
  const said = (one) => /<span class="when" aria-hidden="true">([^<]+)</.exec(html(journeyLists(answer([one]), drawing({ now: T('13:00') }))))[1];
  assert.equal(said(connection(ride('ICE 5', 'longdistance', '13:10', '15:00'))), '13:10 – 15:00 · 1 h 50 min · direct');
  assert.equal(said(connection(ride('ICE 5', 'longdistance', '13:10', '15:10'))), '13:10 – 15:10 · 2 h · direct');
  assert.equal(said(connection(ride('ICE 5', 'longdistance', '13:10', '14:10', { late: 0, lateThere: -1 }))), '13:10 – 14:09 · 59 min · direct');
  const night = answer([connection(ride('N1', 'bus', '23:40', '00:35', { arrDay: 17 })), connection(ride('N1', 'bus', '00:10', '02:15', { day: 17 }))]);
  const out = html(journeyLists(night, drawing({ now: T('23:30') })));
  assert.ok(out.includes('23:40 – 00:35 · 55 min'), out);
  assert.match(out, /<\/ul><h2 class="rows-head day-head">tomorrow<\/h2><ul class="rows journeys"><li>/);
  assert.ok(out.includes('Leaves 00:10, arrives 02:15, 2 hours 5 minutes, direct. In 40 minutes.'), out);
});

test('each day of a list has its own heading: the later ones asked for go on beyond tomorrow', () => {
  const at = (day, hhmm = '07:10') => connection(ride('R1', 'regional', hhmm, '08:00', { day }));
  const headings = (connections) => [...html(journeyLists(answer(connections), drawing())).matchAll(/<h2 class="rows-head day-head">([^<]+)<\/h2>|(\d\d:\d\d) – /g)].map(([, head, time]) => head ?? time);
  assert.deepEqual(headings([at(16, '14:00'), at(17), at(17, '07:40'), at(18), at(23)]), ['14:00', 'tomorrow', '07:10', '07:40', 'on the 18', '07:10', 'on the 23', '07:10']);
  // (nothing today, nor tomorrow, as from a Friday evening: no heading without rows)
  assert.deepEqual(headings([at(18), at(18, '07:40')]), ['on the 18', '07:10', '07:40']);
});

test('a destination in walking distance has the walk first; without any connection that is all, and the word that there is none', () => {
  const near = { walk: { metres: 510, minutes: 7 } };
  const first = html(journeyLists(answer([DIRECT], near), drawing()));
  assert.match(first, /^<ul class="rows journeys"><li><button type="button" class="row journey walk-only" data-focus="walk"><svg[^>]*><path[^>]*><\/path><\/svg><span aria-hidden="true"><b>7 min walk<\/b> · 510 m<\/span><span class="spoken">7 minutes&#39; walk, 510 m<\/span><\/button><\/li><li><button/);
  const only = html(journeyLists(answer([], { ...near, later: null }), drawing()));
  assert.ok(only.includes('walk-only') && only.includes('<p class="panel-empty none">No connections to Erlangen found in the next 24 hours.</p><button type="button" class="retry" data-focus="other">Another destination</button>'), only);
});

test('the end of the list: the later ones, that they are on their way, that they come once back online, or nothing', () => {
  const foot = (more, drawn = {}) => html(journeyLists(answer([DIRECT], more), drawing(drawn))).split('</ul>').at(-1);
  assert.equal(foot({}).replace(/<svg.*?<\/svg>/, '^'), '<div class="later-row"><button type="button" class="later" data-focus="later">^<span>Later connections</span></button></div>');
  assert.equal(foot({}, { loadingLater: true }), '<div class="later-row"><button type="button" class="later" data-focus="later" aria-busy="true"><span>Loading …</span></button></div>');
  assert.equal(foot({}, { lost: true }), '<p class="panel-empty when-back">More connections once back online.</p>');
  assert.equal(foot({ later: null }), '');
  // (all have left while the connection is lost: that more come, not that there are none)
  assert.equal(html(journeyLists(answer([DIRECT]), drawing({ lost: true, now: T('15:00') }))), '<p class="panel-empty when-back">More connections once back online.</p>');
});

test('the band at the foot of a stop\'s details has two buttons, to it and from it, each with its sign and short whatever the stop is called; its name is spoken', () => {
  const out = html(whereBand(drawing(), 'Erlangen'));
  assert.match(out, /^<div class="timetable-head where-foot"><button type="button" class="way-to" data-focus="whence"><svg class="icon"[^>]*><path[^>]*><\/path><\/svg><span class="way">To this stop<small>Connections<\/small><\/span><span class="spoken">To Erlangen<\/span><\/button><button type="button" class="way-from" data-focus="where"><svg class="icon"[^>]*><path[^>]*><\/path><\/svg><span class="way">From this stop<small>Connections<\/small><\/span><span class="spoken">From Erlangen<\/span><\/button><\/div>$/);
  const german = html(whereBand(drawing(words(de, 'de')), 'Erlangen'));
  assert.ok(german.includes('<span class="way">Hierher<small>Verbindungen</small></span><span class="spoken">Nach Erlangen</span>') && german.includes('<span class="way">Ab hier<small>Verbindungen</small></span><span class="spoken">Ab Erlangen</span>'), german);
});

test('a list asked for with other minutes, another pace or another longest walk is not shown as what the head says: quiet while the new one comes, not at all without a connection; and where the server has too many questions, that', () => {
  const waiting = html(journeyLists(answer([DIRECT]), drawing({ waiting: true })));
  assert.ok(waiting.startsWith('<ul class="rows journeys waiting" aria-busy="true"><li>'), waiting.slice(0, 80));
  // (all of them gone while the server has no time: why there are none, before the way to the later ones; not while some are there)
  const none = drawing({ busy: 'again', now: T('15:00') });
  assert.equal(html(journeyLists(answer([DIRECT], { later: T('14:11') }), none)).replace(/<svg.*?<\/svg>/, '^'), '<p class="panel-empty busy">Lots of people are searching right now. Trying again shortly …</p><div class="later-row"><button type="button" class="later" data-focus="later">^<span>Later connections</span></button></div>');
  assert.equal(html(journeyLists(answer([DIRECT], { later: T('14:11') }), { ...none, laterBusy: true })).match(/panel-empty busy/g).length, 1);
  assert.ok(!html(journeyLists(answer([DIRECT], { later: T('14:11') }), drawing({ busy: 'again' }))).includes('busy'));
  const busy = html(journeyLists(answer([DIRECT]), drawing({ waiting: true, busy: 'again' })));
  assert.ok(busy.startsWith('<p class="panel-empty busy">Lots of people are searching right now. Trying again shortly …</p><ul'), busy.slice(0, 160));
  assert.deepEqual(journeyLists(answer([DIRECT]), drawing({ waiting: true, lost: true })), []);
  // (the later ones asked for by hand: said above the button)
  const later = html(journeyLists(answer([DIRECT]), drawing({ laterBusy: true })));
  assert.match(later, /<p class="panel-empty busy">Lots of people are searching right now\.<\/p><div class="later-row"><button type="button" class="later" data-focus="later"><svg.*?<\/svg><span>Later connections<\/span><\/button><\/div>$/);
});

test('the head of the list: start and destination in a box, each a button that changes it, one that swaps them, and one for all that connections are searched with; then what of it is not as usual', () => {
  const out = html(journeysHead(answer([]), drawing({ change: 4, walk: 15, without: ['longdistance', 'coach'] })));
  // (its heading, for those who do not see the box, and for the outline of the page)
  assert.ok(out.includes('<h1 class="spoken">To Erlangen</h1>'), out);
  assert.match(out, /<div class="ends"><div class="ends-box"><div class="two"><button type="button" class="end start" aria-label="Start: Nürnberg Plärrer, change" data-focus="start"><span class="ring"><\/span><span class="name">Nürnberg Plärrer<\/span><\/button><button type="button" class="end goal" aria-label="Destination: Erlangen, change" data-focus="goal"><svg class="icon"[^>]*><path[^>]*><\/path><\/svg><span class="name">Erlangen<\/span><\/button><\/div><div class="when-row">.*<\/div><\/div><button type="button" class="swap" aria-label="Swap start and destination" title="Swap start and destination" data-focus="swap"><svg.*?<\/svg><\/button><button type="button" class="tune set" aria-haspopup="dialog" aria-label="Connection settings" title="Connection settings" data-focus="tune"><svg.*?<\/svg><\/button><\/div><p/);
  assert.ok(out.includes('<p class="facts journey-facts"><span id="without-said" hidden>Without: Long-distance train, Long-distance bus, change it</span><button type="button" class="link without" aria-haspopup="dialog" aria-describedby="without-said" data-focus="without">Without: Long-distance train, Long-distance bus</button> · <span id="least-said" hidden>At least 4 minutes to change, change it</span><button type="button" class="link least" aria-haspopup="dialog" aria-describedby="least-said" data-focus="least">at least 4 min to change</button> · <span id="longest-said" hidden>Maximum walking time, 15 minutes, change it</span><button type="button" class="link longest" aria-haspopup="dialog" aria-describedby="longest-said" data-focus="longest">max. 15 min walk</button></p>'), out);
  const german = html(journeysHead(answer([]), drawing({ ...words(de, 'de'), change: 4, walk: 30, without: ['coach'] })));
  assert.ok(german.includes('aria-label="Start: Nürnberg Plärrer, ändern"') && german.includes('aria-label="Ziel: Erlangen, ändern"') && german.includes('title="Start und Ziel tauschen"'), german);
  assert.ok(german.includes('>Ohne: Fernbus</button>') && german.includes('aria-label="Verbindungseinstellungen"') && german.includes('>mind. 4 min zum Umsteigen</button>') && german.includes('>max. 30 min zu Fuß</button>') && german.includes('>Maximale Gehzeit, 30 Minuten, ändern</span>'), german);
  // (the town below a name that does not say it, as in the heading of a stop)
  const town = html(journeysHead({ ...answer([]), to: { name: 'Rathaus', town: 'Fürth' } }, drawing()));
  assert.ok(town.includes('<span class="name in-town"><span class="stop">Rathaus</span><span class="town">Fürth</span></span>'), town);
  assert.ok(town.includes('aria-label="Destination: Rathaus, Fürth, change"'), town);
});

test('above the list stands only what connections are searched with other than usual, as it says why one that somebody knows is not there; the button has a dot then (#457, #470)', () => {
  const links = (drawn) => [...html(journeysHead(answer([DIRECT]), drawing({ change: 3, ...drawn }))).matchAll(/class="link ([a-z]+)"/g)].map(([, which]) => which);
  assert.deepEqual([links({}), links({ change: 4 }), links({ walk: 15 }), links({ without: ['bus'] }), links({ change: 1, walk: 5, without: ['bus'] })], [[], ['least'], ['longest'], ['without'], ['without', 'least', 'longest']]);
  const dot = (drawn) => html(journeysHead(answer([]), drawing({ change: 3, ...drawn }))).includes('class="tune set"');
  // (the pace as well: another one lists others, though no connection is missing for it)
  assert.deepEqual([dot({}), dot({ change: 4 }), dot({ walk: 15 }), dot({ without: ['bus'] }), dot({ pace: 6 })], [false, true, true, true, true]);
  // (nothing of it at the end of the list)
  assert.match(html(journeyLists(answer([DIRECT]), drawing({ change: 4, without: ['bus'] }))), /Later connections<\/span><\/button><\/div>$/);
});

test('where none is found without a kind of transport, one tap searches with all of them (#457)', () => {
  const none = (drawn, when) => html(journeyLists(answer([], { later: null, when }), drawing(drawn)));
  const other = '<button type="button" class="retry" data-focus="other">Another destination</button>';
  assert.ok(none({ without: ['regional'] }).endsWith(`<p class="panel-empty none">No connections to Erlangen found in the next 24 hours.</p><button type="button" class="retry all" data-focus="all">Search with all modes of transport</button>${other}`), none({ without: ['regional'] }));
  assert.ok(none({}).endsWith(`next 24 hours.</p>${other}`));
  // (none while there are some, nor while the connection is lost, when nothing can be searched)
  assert.ok(!html(journeyLists(answer([DIRECT]), drawing({ without: ['regional'] }))).includes('data-focus="all"'));
  assert.ok(!none({ without: ['regional'], lost: true }).includes('data-focus="all"'));
});

test('a board of connections says which kinds of transport it leaves out (#457)', () => {
  assert.equal(textOf(journeysBoardHead(answer([DIRECT]), drawing({ without: ['longdistance', 'coach'] }))), 'To Erlangenfrom Nürnberg Plärrer · Without: Long-distance train, Long-distance bus');
});

// ---------- at another time (#470) ----------

const leaveAt = (hhmm, day) => ({ kind: 'leave', at: T(hhmm, day) });
const LEAVE = leaveAt('18:00');
const EVENING = connection(ride('S1', 'suburban', '18:04', '18:30', { late: null }));
const MORNING = connection(ride('S1', 'suburban', '08:04', '08:30', { late: null, day: 17 }));

test('below the two ends when the list leaves: now, or its time with its day where that is not today, and then a button back to now', () => {
  const row = (when, more) => /<div class="when-row">.*?<\/div>/.exec(html(journeysHead(answer([]), drawing({ when, ...more }))))[0].replace(/<path[^>]*><\/path>|viewBox="[^"]*" aria-hidden="true"/g, '');
  assert.equal(row(null), '<div class="when-row"><button type="button" class="when-open" aria-haspopup="dialog" aria-label="Leave now, change it" data-focus="when"><svg class="icon" ></svg><span class="says">Leave now</span><svg class="icon down" ></svg></button></div>');
  assert.equal(row(undefined), row(null));
  assert.equal(row(LEAVE), '<div class="when-row"><button type="button" class="when-open" aria-haspopup="dialog" aria-label="Leave at 18:00, change it" data-focus="when"><svg class="icon" ></svg><span class="says">Leave at <b>18:00</b></span><svg class="icon down" ></svg></button><button type="button" class="to-now" aria-label="Leave now" data-focus="to-now">Now</button></div>');
  assert.ok(row(leaveAt('09:00', 17)).includes('aria-label="Leave tomorrow at 09:00, change it"') && row(leaveAt('09:00', 17)).includes('<span class="says">Leave <b>tomorrow</b> at <b>09:00</b></span>'), row(leaveAt('09:00', 17)));
  assert.ok(row(leaveAt('09:00', 20)).includes('Leave <b>the 20</b> at <b>09:00</b>'));
  const german = row(leaveAt('09:00', 17), words(de, 'de'));
  assert.ok(german.includes('<span class="says">Abfahrt <b>tomorrow</b> um <b>09:00</b></span>') && german.includes('aria-label="Abfahrt jetzt" data-focus="to-now">Jetzt<'), german);
});

test('a list whose time is over says so above the connections from now', () => {
  const head = (over, more) => html(journeysHead(answer([]), drawing({ when: null, over, ...more })));
  assert.ok(head(leaveAt('13:30')).endsWith('<p class="ran">13:30 has passed. Connections from now:</p></div>'), head(leaveAt('13:30')));
  assert.ok(head(leaveAt('18:00', 15)).includes('<p class="ran">Yesterday, 18:00 has passed. Connections from now:</p>'), head(leaveAt('18:00', 15)));
  assert.ok(head(leaveAt('13:30'), words(de, 'de')).includes('<p class="ran">13:30 ist vorbei. Verbindungen ab jetzt:</p>'));
  assert.ok(!head(null).includes('class="ran"'));
});

test('a list for a chosen time has no question marks at its lines while no delay of it is known: it is too far ahead for one', () => {
  const head = (connections, more, drawn) => /<div class="when-row">.*?<\/div>/.exec(html(journeysHead(answer(connections, { when: LEAVE, ...more }), drawing({ when: LEAVE, ...drawn }))))[0];
  const list = (connections, more, drawn) => html(journeyLists(answer(connections, { when: LEAVE, ...more }), drawing(drawn)));
  const planned = list([EVENING]);
  assert.match(planned, /^<ul class="rows journeys">/);
  // (nor is anything said of it: a time is always by the timetable)
  assert.match(head([EVENING]), /aria-label="Leave at 18:00, change it".*<span class="says">Leave at <b>18:00<\/b><\/span>/);
  assert.ok(!planned.includes('class="flag') && !planned.includes('no delay reported'), planned);
  assert.ok(planned.includes('S1. Leaves 18:04, arrives 18:30, 26 minutes, direct.</span>'), planned);
  // (one that has a delay: the others then have none reported, as now)
  const late = connection(ride('RE 29', 'regional', '18:10', '18:25', { late: 5 }));
  const some = list([EVENING, late]);
  assert.ok(some.includes('<span class="flag" data-delay="none">?</span>') && some.includes('+5'), some);
  assert.equal(head([EVENING, late]), head([EVENING]));
  // (on time is known as well)
  assert.ok(list([EVENING, connection(ride('RE 29', 'regional', '18:10', '18:25', { late: 0 }))]).includes('data-delay="none">?</span>'));
  assert.ok(list([], { later: null }).includes('<p class="panel-empty none">No connections to Erlangen found for this time.</p>'));
});

test('the day of a chosen time is in the row of the box, not over the list: only the days after it have a heading', () => {
  const at = (day, hhmm) => connection(ride('R1', 'regional', hhmm, '23:00', { day }));
  const headings = (when, connections) => [...html(journeyLists(answer(connections, { when }), drawing())).matchAll(/<h2 class="rows-head day-head">([^<]+)<\/h2>|(\d\d:\d\d) – /g)].map(([, head, time]) => head ?? time);
  assert.deepEqual(headings(leaveAt('08:00', 17), [at(17, '08:04'), at(17, '09:04'), at(18, '05:00')]), ['08:04', '09:04', 'on the 18', '05:00']);
  assert.deepEqual(headings(leaveAt('23:30'), [at(17, '00:10')]), ['tomorrow', '00:10']);
  // (and in the box of a board the same)
  assert.deepEqual(boardOf(journeysBoard(answer([MORNING, at(18, '05:00')], { when: leaveAt('08:00', 17) }), drawing())).map((row) => row.times ?? row), ['08:04 – 08:30', 'on the 18', '05:00 – 23:00']);
});

test('at the right of a connection for a chosen time only stands in how many minutes it leaves, and only within the hour; on a board as well', () => {
  const right = (now) => /<span class="minutes" aria-hidden="true">(.*?)<\/span>(?=<span class="spoken">)/.exec(html(journeyLists(answer([EVENING], { when: LEAVE }), drawing({ now }))))[1].replace(/<[^>]+>/g, '');
  assert.deepEqual([right(T('13:37')), right(T('17:03')), right(T('17:04')), right(T('17:54'))], ['', '', 'in 60 min', 'in 10 min']);
  const board = (now) => boardOf(journeysBoard(answer([EVENING], { when: LEAVE }), drawing({ now })))[0].minutes;
  assert.deepEqual([board(T('13:37')), board(T('17:54'))], ['', 'in 10 min']);
});

test('the head of a board for a chosen time says when it leaves', () => {
  const head = (connections, when, drawn) => journeysBoardHead(answer(connections, { when }), drawing({ when, ...drawn }));
  assert.equal(textOf(head([EVENING], LEAVE)), 'To Erlangenfrom Nürnberg Plärrer · Leave at 18:00');
  assert.equal(saidOf(head([MORNING], leaveAt('08:00', 17))), 'from Nürnberg Plärrer, Leave tomorrow at 08:00');
  // (before the list is there: what is known; and the walk to the stop before it)
  assert.equal(textOf(journeysBoardHead({ from: { name: 'A' }, to: { name: 'B' }, home: 0 }, drawing({ when: LEAVE }))), 'To Bfrom A · Leave at 18:00');
  assert.equal(textOf(journeysBoardHead({ ...answer([EVENING], { when: LEAVE }), home: 9 }, drawing({ when: LEAVE }))), 'To Erlangenfrom Nürnberg Plärrer · 9 min walk · Leave at 18:00');
  // (a time that has passed: that the connections are from now, as above the list; heard as well, see renderJourneys)
  const passed = head([EVENING], null, { over: leaveAt('13:00') });
  assert.equal(textOf(passed), 'To Erlangenfrom Nürnberg Plärrer · 13:00 has passed. Connections from now:');
  assert.equal(saidOf(passed), 'from Nürnberg Plärrer, 13:00 has passed. Connections from now:');
  assert.ok(html(passed).includes('<span class="passed">13:00 has passed. Connections from now:</span>'));
  assert.ok(html(journeysBoard(answer([EVENING], { when: LEAVE }), drawing())).startsWith('<ul class="board-rows conns">'));
  assert.ok(!html(journeysBoard(answer([EVENING], { when: LEAVE }), drawing())).includes('class="flag'));
  assert.equal(html(journeysBoard(answer([], { when: LEAVE, later: null }), drawing())), '<p class="panel-empty none alone">No connections to Erlangen found for this time.</p>');
});


const by = (hhmm, day) => ({ kind: 'arrive', at: T(hhmm, day) });
const NIGHT = { kind: 'last', night: '2026-11-16' };
/** Rides of a U-Bahn: when it leaves, when it is there. A night's have the day they leave on, and the one they are there on. */
const metro = (dep, arr, more) => connection(ride('U1', 'subway', dep, arr, more));
const afterMidnight = (dep, arr) => metro(dep, arr, { day: 17 });
/** What stands in a list from its top to its end: its link to the earlier ones, notes, days, the times of its connections and the lines among them. */
const outline = (nodes) => [...html(nodes).matchAll(/class="earlier"[^>]*>(?:<svg.*?<\/svg>)?<span>([^<]*)<|<p class="(list-note|panel-empty[^"]*|when-back)">([^<]*)|<h2 class="rows-head day-head">([^<]*)|<span class="when" aria-hidden="true">([^·]*) ·|<p class="rows-end"><span>([^<]*)|class="later"[^>]*>(?:<svg.*?<\/svg>)?<span>([^<]*)</g)].map(([, earlier, , note, day, times, end, later]) => (earlier ? `^ ${earlier}` : end ? `-- ${end}` : note ?? day ?? times?.replace(/<\/?b>/g, '*') ?? `v ${later}`));

test('the row says by when the list is to be there, or of which night it has the last ones', () => {
  const says = (when, more) => /<span class="says">(.*?)<\/span>/.exec(html(journeysHead(answer([]), drawing({ when, ...more }))))[1];
  assert.deepEqual([says(by('18:30')), says(by('09:00', 17)), says(NIGHT), says({ ...NIGHT, night: '2026-11-20' })], ['Arrive by <b>18:30</b>', 'Arrive <b>tomorrow</b> by <b>09:00</b>', 'Last connection <b>tonight</b>', 'Last connection <b>night of the 2026-11-20</b>']);
  assert.deepEqual([says(by('18:30'), words(de, 'de')), says(by('09:00', 17), words(de, 'de')), says(NIGHT, words(de, 'de'))], ['Ankunft bis <b>18:30</b>', 'Ankunft <b>tomorrow</b> bis <b>09:00</b>', 'Letzte Verbindung <b>tonight</b>']);
  const out = html(journeysHead(answer([]), drawing({ when: NIGHT })));
  assert.ok(out.includes('aria-label="Last connection tonight, change it"') && out.includes('class="to-now"'), out);
  // (on a board as the time one leaves at)
  assert.equal(textOf(journeysBoardHead(answer([EVENING], { when: by('18:30') }), drawing({ when: by('18:30') }))), 'To Erlangenfrom Nürnberg Plärrer · Arrive by 18:30');
  // and once that is over: the time, or that the last one has left
  const over = (when) => /<p class="ran">(.*?)<\/p>/.exec(html(journeysHead(answer([]), drawing({ when: null, over: when }))))[1];
  assert.deepEqual([over(by('13:30')), over(NIGHT)], ['13:30 has passed. Connections from now:', 'The last one has left. Connections from now:']);
  assert.equal(textOf(journeysBoardHead(answer([EVENING]), drawing({ when: null, over: NIGHT }))), 'To Erlangenfrom Nürnberg Plärrer · The last one has left. Connections from now:');
});

test('a list to be there by a time: the arrivals in bold, and after the last one that is in time that later ones are not', () => {
  const [a, b, c, d] = [['17:30', '17:55'], ['17:35', '18:07'], ['18:00', '18:26'], ['18:05', '18:37']].map(([dep, arr]) => metro(dep, arr, { late: null }));
  const list = (connections, more, drawn) => outline(journeyLists(answer(connections, { when: by('18:30'), earlier: T('17:30'), later: T('18:01'), inTime: true, ...more }), drawing(drawn)));
  assert.deepEqual(list([a, b, c]), ['^ Earlier connections', '17:30 – *17:55*', '17:35 – *18:07*', '18:00 – *18:26*', '-- Later ones arrive after 18:30', 'v Later connections']);
  // (the later ones asked for stand below that, and are not in time)
  assert.deepEqual(list([a, b, c, d]).slice(3), ['18:00 – *18:26*', '-- Later ones arrive after 18:30', '18:05 – 18:37', 'v Later connections']);
  // (one that got late on the way is not in time any more; the minute itself is)
  const late = metro('18:00', '18:26', { late: 5 });
  assert.deepEqual(list([a, b, late]).slice(-3), ['-- Later ones arrive after 18:30', '18:05 – 18:31', 'v Later connections']);
  assert.ok(list([metro('18:00', '18:30')]).includes('18:00 – *18:30*'));
  // none is in time: that above the next ones, without a line among them
  assert.deepEqual(list([d], { earlier: null, inTime: false }), ['Nothing gets there by 18:30. The next ones:', '18:05 – 18:37', 'v Later connections']);
  // (as well where the last one in time has left since)
  assert.deepEqual(list([a, b, c, d], { later: T('18:06') }, { now: T('18:02') }), ['Nothing gets there by 18:30. The next ones:', '18:05 – 18:37', 'v Later connections']);
  // (and in a language written from right to left, whose times are isolated)
  assert.ok(html(journeyLists(answer([a], { when: by('18:30') }), drawing({ lang: 'he' }))).includes('<span class="when" aria-hidden="true">\u206617:30 – <b>17:55</b>\u2069 · '));
});

test('the last connections of a night: after them until when nothing goes, or by when later ones are there', () => {
  const [a, b, c, next] = [['23:46', '00:10'], ['00:03', '00:26'], ['00:59', '01:27'], ['04:34', '04:58']].map(([dep, arr], k) => metro(dep, arr, k ? { day: 17 } : { arrDay: 17 }));
  const list = (connections, last, more) => outline(journeyLists(answer(connections, { when: NIGHT, last, earlier: T('23:46'), later: T('01:00', 17), ...more }), drawing()));
  assert.deepEqual(list([a, b, c], { until: T('04:34', 17) }), ['^ Earlier connections', '23:46 – 00:10', '00:03 – 00:26', '00:59 – 01:27', '-- Then nothing until 04:34', 'v Later connections']);
  // (the night is one: only what leaves from five in the morning on has another day; and the line stays before the first of the later ones)
  assert.deepEqual(list([b, c, next, metro('05:04', '05:30', { day: 17 })], { until: T('04:34', 17) }).slice(3), ['-- Then nothing until 04:34', '04:34 – 04:58', 'tomorrow', '05:04 – 05:30', 'v Later connections']);
  // (as well where that one was held with a minute's difference)
  assert.deepEqual(list([c, next], { until: T('04:36', 17) })[2], '-- Then nothing until 04:34');
  // (one that leaves in the night and waits on the way for the morning is no last one, but a later one)
  assert.deepEqual(list([a, b], { after: T('05:00', 17) }).at(-2), '-- Later ones arrive after 05:00');
  assert.deepEqual(list([a, metro('00:40', '05:12', { day: 17 })], { after: T('05:00', 17) }).slice(1, -1), ['23:46 – 00:10', '-- Later ones arrive after 05:00', '00:40 – 05:12']);
  // (they have all left meanwhile, or none can be reached any more: that above the ones after them)
  assert.deepEqual(list([next], { until: T('04:34', 17) }), ['^ Earlier connections', 'The last one has left. Connections from now:', '04:34 – 04:58', 'v Later connections']);
  assert.deepEqual(list([], { until: T('04:34', 17) }), ['^ Earlier connections', 'v Later connections']);
  // (while what comes after them is asked for: that; with their list so is the line, quiet as they are where another one is awaited)
  assert.deepEqual(outline(journeyLists(answer([], { when: NIGHT, last: { until: T('04:34', 17) }, later: 1 }), drawing({ asking: true }))), ['Loading …', 'v Later connections']);
  assert.deepEqual(outline(journeyLists(answer([a], { when: NIGHT, last: { until: T('04:34', 17) }, later: 1 }), drawing({ asking: true }))).at(-1), 'v Later connections');
  const quiet = (connections, more) => html(journeyLists(answer(connections, more), drawing({ waiting: true })));
  assert.match(quiet([a], { when: NIGHT, last: { until: T('04:34', 17) } }), /<p class="rows-end waiting"><span>Then nothing until 04:34</);
  assert.match(quiet([a], { when: by('18:30') }), /<p class="list-note waiting">Nothing gets there by 18:30/);
  // (one that goes once a day: "until 23:46" would be read as that very one)
  assert.deepEqual(list([a], { until: T('23:46', 17) }), ['^ Earlier connections', '23:46 – 00:10', 'v Later connections']);
  assert.deepEqual(list([a], { until: T('20:46', 17) }).at(-2), '-- Then nothing until 20:46');
  // (none within a day after them: nothing to say of when)
  assert.deepEqual(list([a], { until: null }, { later: null }), ['^ Earlier connections', '23:46 – 00:10']);
  assert.deepEqual(list([], { until: null }, { later: null, earlier: null }), ['No connections to Erlangen found for this time.']);
  // all night long: that above them, and no line
  assert.deepEqual(list([b, c], { allNight: true }), ['^ Earlier connections', 'Connections run all night, so there is no last one.', '00:03 – 00:26', '00:59 – 01:27', 'v Later connections']);
  // (not where there is none to be listed)
  assert.deepEqual(list([], { allNight: true }, { later: null, earlier: null }), ['No connections to Erlangen found for this time.']);
});

test('above a list for another time the way to the earlier ones, where there are any still to come, and below it the one to the later ones, each with its sign, in the row', () => {
  const top = (more, drawn) => outline(journeyLists(answer([metro('18:04', '18:30')], { when: LEAVE, earlier: T('18:00'), ...more }), drawing(drawn)))[0];
  assert.equal(top(), '^ Earlier connections');
  assert.match(html(journeyLists(answer([EVENING], { when: LEAVE, earlier: T('18:00') }), drawing())), /^<div class="list-top"><button type="button" class="earlier" data-focus="earlier"><svg.*?<\/svg><span>Earlier connections<\/span><\/button><\/div>/);
  // (none, or they have all left by now; and a list from now has none)
  assert.deepEqual([top({ earlier: null }), top({ earlier: T('13:37') }), top({ when: null, earlier: undefined })], Array(3).fill('18:04 – 18:30'));
  // (on their way; and without a connection none, as for the later ones)
  assert.match(html(journeyLists(answer([EVENING], { when: LEAVE, earlier: T('18:00') }), drawing({ loadingEarlier: true }))), /class="earlier" data-focus="earlier" aria-busy="true"><span>Loading …</);
  assert.match(html(journeyLists(answer([EVENING]), drawing())), /<div class="later-row"><button type="button" class="later" data-focus="later"><svg.*?<\/svg><span>Later connections<\/span><\/button><\/div>/);
  assert.equal(top({}, { lost: true }), '18:04 – 18:30');
  // (the server has too many questions for them: that below it)
  assert.deepEqual(outline(journeyLists(answer([EVENING], { when: LEAVE, earlier: T('18:00') }), drawing({ earlierBusy: true }))).slice(0, 2), ['^ Earlier connections', 'Lots of people are searching right now.']);
});

test('where a list begins on a day before the one its row names, every day has its name', () => {
  const list = (when, connections, more, drawn) => outline(journeyLists(answer(connections, { when, later: null, ...more }), drawing(drawn)));
  const early = metro('23:40', '00:20', { arrDay: 17 });
  assert.deepEqual(list(by('00:30', 17), [early, afterMidnight('00:05', '00:25')]), ['on the 16', '23:40 – *00:20*', 'tomorrow', '00:05 – *00:25*', '-- Later ones arrive after 00:30']);
  assert.deepEqual(list(by('00:30', 17), [afterMidnight('00:05', '00:25')]), ['00:05 – *00:25*', '-- Later ones arrive after 00:30']);
  assert.deepEqual(list(leaveAt('08:00', 17), [metro('23:40', '23:59'), MORNING]), ['on the 16', '23:40 – 23:59', 'tomorrow', '08:04 – 08:30']);
  // (of a night by the day it begins on)
  assert.deepEqual(list({ kind: 'last', night: '2026-11-17' }, [afterMidnight('00:05', '00:25'), metro('23:40', '23:59', { day: 17 }), metro('00:10', '00:40', { day: 18 })], { last: { until: null } }), ['on the 16', '00:05 – 00:25', 'tomorrow', '23:40 – 23:59', '00:10 – 00:40']);
});

/** A connection with a change, and what missing that leaves (#470). */
const changing = (dep, stranded, { day = 16, ...more } = {}) => connection(ride('U3', 'subway', dep, dep, { day }), ride('S1', 'suburban', dep, '23:59', { day, change: 4, stranded, ...more }));

test('a connection where a missed change leaves nothing more that night says so in its row, and in its sentence', () => {
  const row = (one, more) => html(journeyLists(answer([one]), drawing(more)));
  const line = (one, more) => /<span class="missed" aria-hidden="true">(.*?)<\/span>/.exec(row(one, more))?.[1] ?? null;
  assert.equal(line(changing('23:10', { until: null })), 'If you miss the change, <b>nothing more tonight</b>');
  assert.equal(line(changing('23:10', { until: T('04:45', 17) })), 'If you miss the change, <b>nothing more tonight</b>');
  assert.equal(line(changing('00:59', { until: T('04:45', 17) }, { day: 17 })), 'If you miss the change, <b>nothing more tonight</b>');
  // (in the afternoon, today; and where something goes in the night still, when one is there)
  assert.equal(line(changing('16:10', { until: T('05:45', 17) })), 'If you miss the change, <b>nothing more today</b>');
  assert.equal(line(changing('18:00', { until: T('05:45', 17) })), 'If you miss the change, <b>nothing more tonight</b>');
  assert.equal(line(changing('23:10', { until: T('02:30', 17), arrival: T('02:55', 17) })), 'If you miss the change, <b>you are not there before 02:55</b>');
  // (of another night than this one, whose "tonight" it is not: when one is there)
  assert.equal(line(changing('23:10', { until: T('04:45', 18), arrival: T('05:20', 18) }, { day: 17 })), 'If you miss the change, <b>you are not there before 05:20</b>');
  assert.equal(line(changing('23:10', { until: null }), words(de, 'de')), 'Wenn man den Umstieg verpasst, <b>fährt nichts mehr</b>');
  // (nothing to say: another one goes)
  assert.deepEqual([line(changing('23:10', undefined)), line(changing('23:10', null)), line(DIRECT)], [null, null, null]);
  // (one goes and is there only in the morning; not where that is about a day later, whose time would be read as that very day's)
  assert.equal(line(changing('23:10', { arrival: T('05:48', 17) })), 'If you miss the change, <b>you are not there before 05:48</b>');
  assert.equal(line(changing('23:10', { arrival: T('05:48', 17) }), words(de, 'de')), 'Wenn man den Umstieg verpasst, <b>ist man erst 05:48 da</b>');
  assert.equal(line(changing('14:15', { arrival: T('14:40', 17) })), null);
  // (one that goes once a day)
  assert.equal(line(changing('14:15', { until: T('14:15', 17), arrival: T('14:40', 17) })), 'If you miss the change, <b>nothing more today</b>');
  assert.equal(line(changing('14:15', { until: T('14:15', 18), arrival: T('14:40', 18) }, { day: 17 })), 'If you miss the change, <b>nothing more today</b>');
  // (of several changes the one that leaves one the longest)
  const twice = connection(ride('U3', 'subway', '23:00', '23:05'), ride('S1', 'suburban', '23:10', '23:30', { change: 5, stranded: { until: T('02:30', 17), arrival: T('02:55', 17) } }), ride('10', 'bus', '23:40', '23:50', { change: 10, stranded: { until: T('05:10', 17), arrival: T('05:20', 17) } }));
  assert.equal(line(twice), 'If you miss the change, <b>nothing more tonight</b>');
  const either = (first, second) => connection(ride('U3', 'subway', '23:00', '23:05'), ride('S1', 'suburban', '23:10', '23:30', { change: 5, stranded: first }), ride('10', 'bus', '23:40', '23:50', { change: 10, stranded: second }));
  assert.equal(line(either({ until: T('02:30', 17), arrival: T('02:55', 17) }, { arrival: T('05:48', 17) })), 'If you miss the change, <b>you are not there before 05:48</b>');
  assert.equal(line(either({ until: null }, { arrival: T('05:48', 17) })), 'If you miss the change, <b>nothing more tonight</b>');
  const said = (one, more) => /<span class="spoken">([^<]*)<\/span><\/button>/.exec(row(one, more))[1];
  assert.match(said(changing('14:10', { until: null })), /1 change\. In 33 minutes\. If you miss the change, nothing more today\.$/);
  assert.match(said(changing('23:10', { until: null })), /1 change\. If you miss the change, nothing more tonight\.$/);
  // (no sign of a warning; and on a board in small print)
  assert.ok(!row(changing('23:10', { until: null })).includes('class="icon sign"'));
  assert.equal(partsOf(journeysBoard(answer([changing('23:10', { until: null })]), drawing())[0], 'small').map(textOf)[0], '1 change\u00a0· If you miss the change, nothing more tonight');
});

test('an open connection says below the minutes to change when one is there after missing it, for as long as the change is to come', () => {
  const one = (stranded, more) => connection(legOf('U1', 'subway', 'A', '22:40', 'B', '22:50'), legOf('S1', 'suburban', 'B', '22:56', 'C', '23:20', { change: 6, stranded, ...more }));
  const gap = (stranded, drawn, more) => rowsOf(connectionTimeline(opened(one(stranded, more)), drawing(drawn))).filter(({ kind }) => kind === 'change').map(({ seen, said }) => [seen, said])[0];
  assert.deepEqual(gap({ until: T('04:45', 17), arrival: T('05:12', 17) }), ['6 min to change|If you miss the change, |you are not there before 05:12', '6 minutes to change. If you miss the change, you are not there before 05:12']);
  assert.deepEqual(gap({ until: null }), ['6 min to change|If you miss the change, |nothing more tonight', '6 minutes to change. If you miss the change, nothing more tonight']);
  assert.deepEqual(gap({ until: T('22:56', 17), arrival: T('23:20', 17) })[0], '6 min to change|If you miss the change, |nothing more tonight');
  assert.deepEqual([gap(null), gap(undefined)], Array(2).fill(['6 min to change', '6 minutes to change']));
  assert.deepEqual(gap({ arrival: T('05:48', 17) }), ['6 min to change|If you miss the change, |you are not there before 05:48', '6 minutes to change. If you miss the change, you are not there before 05:48']);
  // (once it is missed, or one is on that ride, it is no question any more)
  assert.deepEqual(gap({ until: null }, {}, { change: 0 }), ['✕|Connection missed', '']);
  assert.deepEqual(gap({ until: null }, { now: T('23:00') }), ['6 min to change', '6 minutes to change']);
  // (after a walk below what it says there)
  const walked = connection(legOf('U1', 'subway', 'A', '22:40', 'B', '22:50'), walk(2, 150), legOf('S1', 'suburban', 'C', '22:56', 'D', '23:20', { change: 4, stranded: { until: T('04:45', 17), arrival: T('05:12', 17) } }));
  const [on] = rowsOf(connectionTimeline(opened(walked), drawing())).filter(({ kind }) => kind === 'walk');
  assert.deepEqual([on.seen, on.said], ['2 min walk| · 150 m|then 4 min to change|If you miss the change, |you are not there before 05:12', '2 minutes’ walk, 150 m, then 4 minutes to change. If you miss the change, you are not there before 05:12']);
});

test('what a list knew of a missed change stays with its connection as that opens, where the server had no time to look for it', () => {
  const [held, fresh] = [changing('23:10', { until: null }), changing('23:10', undefined)];
  delete fresh.legs[1].stranded;
  assert.deepEqual(keepMissed(fresh, held).legs.map(({ stranded }) => stranded), [undefined, { until: null }]);
  assert.equal(keepMissed(changing('23:10', null), held).legs[1].stranded, null);
  assert.equal(keepMissed(fresh, changing('23:20', { until: null })), fresh);
  assert.equal(keepMissed(fresh, undefined), fresh);
});

test('the earlier connections go above those listed, and stay there as the list is asked for again', () => {
  const at = (hhmm) => metro(hhmm, '20:00');
  const [a, b, c, d, e, f] = ['17:00', '17:10', '17:20', '17:30', '17:40', '17:50'].map(at);
  const first = answer([c, d], { when: by('20:00'), since: T('17:20'), earlier: T('17:20'), later: T('17:31') });
  const wide = prependConnections(first, answer([a, b], { earlier: T('17:00'), later: T('17:20') }));
  assert.deepEqual([wide.connections, wide.earlier, wide.later, wide.since], [[a, b, c, d], T('17:00'), T('17:31'), null]);
  // (once more the same: nothing twice; and none before them any more)
  assert.deepEqual(prependConnections(wide, answer([a], { earlier: null })).connections, [a, b, c, d]);
  assert.equal(prependConnections(wide, answer([], { earlier: null })).earlier, null);
  // (asked for again: the last ones that are in time are others now; what was above and below them stays)
  const both = appendConnections(wide, answer([e, f], { later: T('17:51') }));
  const again = mergeConnections(both, answer([c, d], { earlier: T('17:20'), later: T('17:31') }));
  assert.deepEqual([again.connections, again.earlier, again.later, again.widened], [[a, b, c, d, e, f], T('17:00'), T('17:51'), true]);
  const other = mergeConnections(both, answer([b, c], { earlier: T('17:10'), later: T('17:21') }));
  assert.deepEqual([other.connections, other.earlier], [[a, b, c, d, e, f], T('17:00')]);
  // (without having asked for them the list is as the answer has it)
  assert.deepEqual(mergeConnections(first, answer([d, e], { earlier: T('17:30'), later: T('17:41') })).connections, [d, e]);
  assert.deepEqual(mergeConnections(wide, answer([c, d], { earlier: null, later: T('17:31') })).connections, [c, d]);
  // (asked for, and there were none: nor is there a way to them once the list is asked for again)
  const tried = prependConnections(first, answer([], { earlier: null }));
  assert.equal(mergeConnections(tried, answer([c, d], { earlier: T('17:20'), later: T('17:31') })).earlier, null);
  // (with what an answer has beside them, and the delays they were given without)
  const beside = connection(ride('B', 'bus', '17:05', '20:00'));
  assert.deepEqual(prependConnections(first, answer([a], { also: [beside], earlier: null })).also, [beside]);
});

test('a board to be there by a time ends with the last one that is, and has the earlier ones above', () => {
  const [a, b, c] = [['17:30', '17:55'], ['17:35', '18:07'], ['18:05', '18:37']].map(([dep, arr]) => metro(dep, arr));
  const nodes = (connections, more, drawn) => journeysBoard(answer(connections, more), drawing(drawn));
  const said = (...args) => boardOf(nodes(...args)).map((row) => row.times ?? row);
  assert.deepEqual(said([a, b, c], { when: by('18:30') }), ['17:30 – 17:55', '17:35 – 18:07', 'Later ones arrive after 18:30']);
  assert.match(html(nodes([a, b, c], { when: by('18:30') })), /^<ul class="board-rows conns to-end">.*<li class="day end"><span>Later ones arrive after 18:30<\/span><\/li><\/ul>$/);
  assert.deepEqual(said([a, b, afterMidnight('04:34', '05:00')], { when: NIGHT, last: { until: T('04:34', 17) } }), ['17:30 – 17:55', '17:35 – 18:07', 'Then nothing until 04:34']);
  // (none in time, or no last one: from the first on, as any other, and the head says why)
  assert.deepEqual(said([c], { when: by('18:30') }), ['18:05 – 18:37']);
  assert.ok(html(nodes([c], { when: by('18:30') })).startsWith('<ul class="board-rows conns"><li class="conn">'));
  const head = (when, connections, more) => textOf(journeysBoardHead(answer(connections, { when, ...more }), drawing({ when })));
  assert.equal(head(by('18:30'), [c]), 'To Erlangenfrom Nürnberg Plärrer · Arrive by 18:30 · Nothing gets there by 18:30. The next ones:');
  assert.equal(head(NIGHT, [afterMidnight('00:05', '00:25')], { last: { allNight: true } }), 'To Erlangenfrom Nürnberg Plärrer · Last connection tonight · Connections run all night, so there is no last one.');
});

test('an open connection more than an hour ahead, of which no delay is known, has no question mark at its stops', () => {
  const [stop, other] = ['A', 'B'];
  const one = (late) => connection(legOf('S1', 'suburban', stop, '18:04', other, '18:30', { late }));
  const drawn = (late, now) => { const data = opened(one(late)); const context = drawing({ now }); return [html(connectionHead(data, context)), html(connectionTimeline(data, context))]; };
  const [head, line] = drawn(null, T('13:37'));
  assert.ok(head.includes('<span aria-hidden="true">26 min · direct</span><span class="spoken">26 minutes, direct</span>'), head);
  assert.ok(!line.includes('>?<'), line);
  // (within the hour one would be reported by now)
  assert.ok(drawn(null, T('17:04'))[1].includes('>?<'));
});

// ---------- from where the rider is ----------

// The rider's place never reaches the server: it answers from the stop next
// to it, and the page puts the walk from the place before the first ride.
const HERE = { lat: 49.4500, lon: 11.0600 };
const SET = { pace: 5, walk: 10, now: T('13:37') }; // (their walking pace and longest walk, and the time)
const from = (one, k, place) => { const { legs } = one; const i = legs.indexOf(legs.filter((leg) => leg.kind === 'ride')[k]); return { ...one, legs: legs.with(i, { ...legs[i], from: { ...legs[i].from, ...place } }) }; };
// (186 m north of the rider: 3 minutes at 5 km/h, 240 m)
const NEAR = { lat: 49.4500 + 186 / 111_320, lon: 11.0600 };
// (606 m south of them: 10 minutes, 790 m)
const FAR = { lat: 49.4500 - 606 / 111_320, lon: 11.0600 };

test('a journey from where the rider is starts at the nearest served stop within half an hour that is not where they go, however short their longest walk; else the page says why it cannot', () => {
  const north = (metres) => ({ lat: 49.4500 + metres / 111_320, lon: 11.0600 });
  const here = { ...HERE, accuracy: 20 };
  const stops = (...all) => all.map((metres) => ({ name: `${metres} m`, metres }));
  const goal = north(5000);
  assert.deepEqual(startFrom(here, goal, stops(240, 600), 5), { start: { name: '240 m', metres: 240 }, mine: 312 });
  // (1.92 km are the half hour at 5 km/h, 2.5 km of a way)
  assert.deepEqual(startFrom(here, goal, stops(1923), 5), { start: { name: '1923 m', metres: 1923 }, mine: 2500 });
  assert.deepEqual([startFrom(here, goal, stops(1924), 5), startFrom(here, goal, stops(1200), 3)], [{ why: 'far' }, { why: 'far' }]);
  assert.deepEqual(startFrom(here, goal, [], 5), { why: 'far' });
  // (a place that may be a quarter away from the true one, as in a train)
  assert.deepEqual(startFrom({ ...here, accuracy: 501 }, goal, stops(240), 5), { why: 'vague' });
  assert.deepEqual(startFrom({ ...here, accuracy: 500 }, goal, stops(240), 5), { start: { name: '240 m', metres: 240 }, mine: 312 });
  // (at the very stop to go to: from here to here is no journey; some way from it, it is, also where that is the nearest stop)
  assert.deepEqual(startFrom(here, north(149), stops(240), 5), { why: 'there', walk: { metres: 190, minutes: 3 } });
  assert.deepEqual(startFrom(here, north(151), stops(240), 5), { start: { name: '240 m', metres: 240 }, mine: 312 });
  // (and with no other stop around, the walk is all there is to say)
  assert.deepEqual(startFrom(here, north(600), stops(2000), 5), { why: 'walk', walk: { metres: 780, minutes: 10 } });
});

test('from where the rider is each connection begins with the walk to where its first ride leaves, not by way of the stop the server was asked from', () => {
  const list = fromPlace(answer([from(BUS_THEN_S1, 0, NEAR), from(WALK_THEN_S1, 0, FAR)]), HERE, SET);
  assert.deepEqual(list.connections.map(({ legs }) => legs.map((leg) => (leg.kind === 'walk' ? [leg.minutes, leg.metres, leg.own ?? false] : leg.line))), [[[3, 240, true], '10', [1, 15, false], 'S1'], [[10, 790, true], 'S1']]);
  assert.deepEqual(list.place, HERE);
  // (at another pace; at the very platform there is none; where the answer does not say where a ride leaves it is as it came)
  assert.equal(fromPlace(answer([from(BUS_THEN_S1, 0, NEAR)]), HERE, { ...SET, pace: 3 }).connections[0].legs[0].minutes, 5);
  assert.equal(fromPlace(answer([from(DIRECT, 0, HERE)]), HERE, SET).connections[0].legs.length, 1);
  assert.deepEqual(fromPlace(answer([WALK_THEN_S1]), HERE, SET).connections, [WALK_THEN_S1]);
  // (what a connection is known by stays the same)
  assert.deepEqual(ridesAsked({ legs: [] }), ridesAsked({ legs: [walk(1)] }));
});

test('from where the rider is the list goes by when to set off, and has the walk alone where it is no longer than their longest', () => {
  // (the later train is a longer walk away: one sets off earlier for it)
  const list = fromPlace(answer([from(connection(ride('U1', 'subway', '13:50', '13:58')), 0, NEAR), from(connection(ride('S1', 'suburban', '13:52', '14:07')), 0, FAR)]), HERE, SET);
  assert.deepEqual(connectionsShown(list, T('13:37')).map(({ legs }) => legs[1].line), ['S1', 'U1']);
  const alone = (to, set = SET) => fromPlace({ ...answer([from(DIRECT, 0, HERE)], { walk: { metres: 1200, minutes: 15 } }), to: { name: 'Ziel', ...to } }, HERE, set).walk;
  assert.deepEqual(alone(NEAR), { metres: 240, minutes: 3 });
  const further = { lat: 49.4500 + 700 / 111_320, lon: 11.06 };
  assert.deepEqual([alone(further), alone(further, { ...SET, walk: 15 })], [null, { metres: 910, minutes: 11 }]);
});

/**
 * A list from the rider's place, asked from a stop `start` metres north of them, whose rides leave so many metres north:
 * those of 'start' from the stop itself. (`mine` as the straight line to it, as well.) A minute apart from 14:20 on, or [metres, leaves, arrives].
 */
const listFrom = (start, rides, set = {}, { also = [], ...more } = {}) => {
  const place = (metres) => ({ lat: 49.4500 + metres / 111_320, lon: 11.0600 });
  const connectionsOf = (list) => list.map((one, k) => {
    const [metres, leaves, arrives] = [one, `14:${20 + k}`, '14:50'].map((usual, i) => [one].flat()[i] ?? usual);
    return from(connection(ride(`${metres}`, 'bus', leaves, arrives)), 0, { ...place(metres), ...(metres === start || Math.abs(metres - start) === 20 ? { station: 'start' } : {}) });
  });
  return fromPlace({ ...answer(connectionsOf(rides), { also: connectionsOf(also), ...more }), from: { id: 'start', name: 'Ab', ...place(start) }, to: { id: 'z', name: 'Ziel', ...place(more.goal ?? 9000) } }, HERE, { ...SET, ...set, ...(set.mine ? { mine: estimated(set.mine) } : {}) });
};
const lines = ({ connections }) => connections.map(({ legs }) => legs.find(({ kind }) => kind === 'ride').line);

test('from where the rider is no connection begins with a walk longer than their longest, but from the nearest stop, however far that is, which the list says (#449)', () => {
  // (186 m are 3 minutes, 606 m 10, 700 m 11, 900 m 15)
  const near = listFrom(186, [186, 606, 700, 900], { mine: 186 });
  assert.deepEqual([lines(near), near.farther], [['186', '606'], null]);
  assert.deepEqual(['5', '15', '20'].map((walk) => lines(listFrom(186, [186, 606, 700, 900], { mine: 186, walk: Number(walk) })).length), [1, 4, 4]);
  // (the nearest one 14 minutes away: that, whichever of its platforms, and no stop that is further)
  const far = listFrom(880, [880, 900, 1300], { mine: 880 });
  assert.deepEqual([lines(far), far.farther], [['880', '900'], 14]);
  // (as its first ride has it, from the platform it leaves: 15 minutes)
  assert.equal(listFrom(880, [900], { mine: 880 }).farther, 15);
  assert.equal(listFrom(860, [860], { mine: 860, walk: 15 }).farther, null);
  // (its rides stay as they walk away from it, and it is not said to be the nearest, which it may be no more; nor after a
  // reload in another place)
  const away = listFrom(860, [860, 1300], { mine: 186 });
  assert.deepEqual([lines(away), away.farther], [['860'], null]);
  assert.equal(listFrom(860, [860], { mine: 1 }).farther, null);
  // (what the list had shown stays, though they are a step further from it now)
  assert.deepEqual(lines(listFrom(186, [186, 700], { seen: new Set(['700-14:21 s-700']) })), ['186', '700']);
});

test('where nothing leaves within the longest walk of the rider, what there is is listed rather than none, once no later one is looked for (#449)', () => {
  // (the nearest stop has no ride of its own there: from the next one, 15 minutes away)
  const only = (settled, more) => listFrom(186, [900, 1000], { mine: 186, settled }, more);
  assert.deepEqual([lines(only(false)), lines(only(true))], [[], ['900', '1000']]);
  // (which the list says: the nearest stop with connections is 15 minutes away)
  assert.deepEqual([only(false), only(true)].map(({ farther, beyond }) => [farther, beyond]), [[null, false], [15, true]]);
  // (also where the nearest one, without any, is 14 minutes away: not that it is)
  const both = listFrom(860, [1000], { mine: 860, settled: true });
  assert.deepEqual([lines(both), both.farther, both.beyond], [['1000'], 16, true]);
  assert.equal(listFrom(860, [860], { mine: 860, settled: true }).beyond, false);
  // (once it has shown them they stay while later ones are on their way, and those come after them)
  const seen = new Set(['900-14:20 s-900', '1000-14:21 s-1000']);
  const [asking, more] = [false, true].map((settled) => listFrom(186, [900, 1000, 1100], { mine: 186, seen, settled }));
  assert.deepEqual([lines(asking), asking.farther, asking.beyond], [['900', '1000'], 15, true]);
  assert.deepEqual(lines(more), ['900', '1000', '1100']);
  // (and beside one that is near enough, as it comes, without a word)
  const near = listFrom(186, [900, 1000, 186, 1100], { mine: 186, seen, settled: true });
  assert.deepEqual([lines(near), near.farther, near.beyond], [['900', '1000', '186'], null, false]);
  // (and the walk alone, up to half an hour, where that is all)
  const walkOnly = (goal, settled) => listFrom(186, [], { mine: 186, settled }, { goal }).walk;
  assert.deepEqual([walkOnly(900, false), walkOnly(900, true), walkOnly(1924, true)], [null, { metres: 1170, minutes: 15 }, null]);
  // (where the nearest stop is further than the destination, that is a walk like the one there)
  assert.deepEqual(listFrom(900, [900], { mine: 900 }, { goal: -700 }).walk, { metres: 910, minutes: 11 });
});

test('what counts is what the rider can still reach: those near enough that leave before they are there leave the list to the ones further away, and the walk (#449)', () => {
  // (606 m are 10 minutes: too late for 13:45, but for 13:47)
  const at = (leaves, settled = true) => listFrom(186, [[606, leaves], [900, '14:30']], { mine: 186, settled });
  assert.deepEqual(['13:45', '13:47'].map((leaves) => connectionsShown(at(leaves), T('13:37')).length), [1, 1]);
  assert.deepEqual(['13:45', '13:47'].map((leaves) => [at(leaves).farther, at(leaves).beyond]), [[15, true], [null, false]]);
  assert.deepEqual(connectionsShown(at('13:45', false), T('13:37')), []);
  // (the walk to a destination 15 minutes away, where none can be reached)
  const walkTo = (leaves) => listFrom(186, [[606, leaves]], { mine: 186, settled: true }, { goal: 900 }).walk?.minutes ?? null;
  assert.deepEqual([walkTo('13:45'), walkTo('13:47')], [15, null]);
});

test('from where the rider is the list has what the answer has beside its connections, where no connection of it does as well (#449)', () => {
  // (the server is asked from the stop 186 m away: from the one 900 m away one leaves later and is there sooner, which is too
  // far for the rider at 10 minutes, not at 15)
  const also = [[186, '14:20', '15:00']];
  const list = (walk, more = {}) => lines(listFrom(186, [[900, '14:35', '14:50']], { mine: 186, walk, ...more }, { also }));
  assert.deepEqual([list(10), list(15)], [['186'], ['900']]);
  // (once shown, it stays)
  assert.deepEqual(list(15, { seen: new Set(['186-14:20 start']) }), ['900', '186']);
  // (nor is it left out where it is there sooner, leaves later or needs fewer changes)
  const beside = (one, two, changes = 0) => {
    const data = { ...answer([from(connection(ride('X', 'bus', ...one)), 0, FAR)], { also: [from(connection(ride('S', 'bus', ...two)), 0, NEAR)] }) };
    data.connections[0].changes = changes;
    return lines(fromPlace(data, HERE, SET)).length;
  };
  assert.deepEqual([beside(['14:20', '14:50'], ['14:10', '14:55']), beside(['14:20', '14:50'], ['14:10', '14:49']), beside(['14:20', '14:50'], ['14:14', '14:55']), beside(['14:20', '14:50'], ['14:10', '14:55'], 1)], [1, 2, 2, 2]);
  // (those that begin with a longer walk, where there are no connections: as those, once no later ones are looked for)
  const longer = (settled) => { const { farther, beyond, ...data } = listFrom(186, [], { mine: 186, settled }, { also: [900, 700], later: null }); return [lines(data), farther, beyond]; };
  assert.deepEqual([longer(false), longer(true)], [[[], null, false], [['900', '700'], 11, true]]);
  // (nor is any more than half an hour away: 1923 m at 5 km/h)
  assert.deepEqual(lines(listFrom(186, [], { mine: 186, settled: true }, { also: [1923, 1930] })), ['1923']);
  // (one near enough to the rider, though not to the stop they are asked from, at once)
  assert.deepEqual(lines(listFrom(186, [], { mine: 186 }, { also: [-606] })), ['-606']);
});

// The ways on the footpaths (#449), as FootpathsAround finds them: a stop by how far it is to the north of the rider.
const NORTH = (metres) => ({ lat: 49.4500 + metres / 111_320, lon: 11.0600 });
const onWays = (ways) => ({ lat }, whole) => ways[`${Math.round((lat - 49.45) * 111_320)}${whole ? ' whole' : ''}`];

test('along the footpaths a journey from where the rider is starts at the stop that is nearest on foot, which another one may be as the crow flies (#449)', () => {
  const here = { ...HERE, accuracy: 20 };
  const stops = [240, 300, 400].map((metres) => ({ name: `${metres} m`, metres, ...NORTH(metres) }));
  const start = (ways) => { const { start: stop, mine, why } = startFrom(here, NORTH(5000), stops, 5, onWays(ways)); return stop ? [stop.name, mine] : why; };
  assert.deepEqual(start({ '240 whole': { metres: 900 }, '300 whole': { metres: 410 }, '400 whole': { metres: 415 } }), ['300 m', 410]);
  // (what the footpaths say nothing of is reckoned, 30 % longer; a way that must lead around those that are there is that long at the least)
  assert.deepEqual(start({ '240 whole': { metres: 900 } }), ['300 m', 390]);
  assert.deepEqual(start({ '240 whole': { least: 1500 }, '300 whole': { least: 100 }, '400 whole': { metres: 380 } }), ['400 m', 380]);
  assert.deepEqual(start({ '240 whole': { metres: 2510 }, '300 whole': { least: 2501 }, '400 whole': { least: 2501 } }), 'far');
  // (one without a way of half an hour is behind any other; where none has one, the footpaths have a gap where they are)
  assert.deepEqual(start({ '240 whole': null, '300 whole': { metres: 1500 }, '400 whole': { least: 1400 } }), ['400 m', 1400]);
  assert.deepEqual(start({ '240 whole': null, '300 whole': null, '400 whole': null }), ['240 m', 312]);
  // (and so is the walk to the destination, where that is all there is)
  assert.deepEqual(startFrom(here, NORTH(600), [], 5, onWays({ '600 whole': { metres: 1210, path: [1, 2, 3, 4] } })).walk, { metres: 1210, minutes: 15, path: [1, 2, 3, 4] });
});

test('along the footpaths the walk to a ride and to the destination is as long as its way, and has it for the map (#449)', () => {
  const path = [49.45, 11.06, 49.451, 11.061, NEAR.lat, NEAR.lon];
  const set = { ...SET, walkTo: onWays({ 186: { metres: 612, path }, '-606': { least: 900 }, '5000 whole': { metres: 700, path: [49.45, 11.06, 49.46, 11.06] } }) };
  const data = { ...answer([from(BUS_THEN_S1, 0, NEAR), from(WALK_THEN_S1, 0, FAR)]), to: { name: 'Ziel', ...NORTH(5000) } };
  const list = fromPlace(data, HERE, { ...set, walk: 15 });
  assert.deepEqual(list.connections.map(({ legs }) => legs[0]), [{ kind: 'walk', own: true, metres: 610, minutes: 8, path }]);
  assert.deepEqual(list.walk, { metres: 700, minutes: 9, path: [49.45, 11.06, 49.46, 11.06] });
  // (the other one begins with 900 m at the least: further than all the way there. Without that way, the 30 % on top)
  assert.deepEqual(fromPlace(data, HERE, { ...set, walk: 15, walkTo: onWays({ '-606': { least: 1100 } }) }).connections.map(({ legs }) => [legs[0].metres, legs[0].minutes, legs[0].path]), [[240, 3, undefined], [1100, 14, undefined]]);
  // (a stop and a destination without a way of half an hour are no walk, however near they are; where that is so of the start as well, the footpaths have a gap where they are)
  const near = { ...data, from: { ...data.from, ...NEAR }, to: { name: 'Ziel', ...NORTH(700) } };
  const cut = (ways) => { const { connections, walk } = fromPlace(near, HERE, { ...set, walk: 15, walkTo: onWays(ways) }); return [connections.map(({ legs }) => legs[0].metres), walk?.metres ?? null]; };
  assert.deepEqual(cut({ '186 whole': { metres: 250 }, 186: { metres: 250 }, '-606': null, '700 whole': null }), [[250], null]);
  assert.deepEqual(cut({ '186 whole': null, 186: null, '-606': null, '700 whole': null }), [[240, 790], 910]);
  // an open one, on the map: from the place along the way, to where the ride leaves
  const one = fromPlace(opened(from(DIRECT, 0, NEAR)), HERE, set);
  assert.deepEqual([one.connection.legs[0].minutes, one.connection.legs[0].path], [8, path]);
  const way = { ...one, rides: [{ path: [NEAR.lat, NEAR.lon, 49.1, 11.1], stops: [NEAR, { lat: 49.1, lon: 11.1 }] }] };
  assert.deepEqual(connectionWay(way).walks[0], [HERE, { lat: 49.451, lon: 11.061 }, NEAR]);
  assert.ok(wholeWay(way).includes(49.451));
});

test('the walks from where the rider is are asked for all at once: to the two stops, and to where the first ride of each connection leaves (#449)', () => {
  const [a, z] = [{ id: 'a', ...NORTH(10) }, { id: 'z', ...NORTH(9000) }];
  const list = { ...answer([from(BUS_THEN_S1, 0, NEAR), from(WALK_THEN_S1, 0, FAR)], { also: [from(DIRECT, 0, NORTH(50))] }), from: a, to: z };
  assert.deepEqual(walksAsked(list), [{ ...NORTH(10), whole: true }, { ...NORTH(9000), whole: true }, NEAR, FAR, NORTH(50)].map(({ lat, lon, whole = false }) => ({ lat, lon, whole })));
  assert.deepEqual(walksAsked({ ...opened(from(DIRECT, 0, NEAR)), from: a, to: z }).at(-1), { ...NEAR, whole: false });
  // (an answer that does not say where a ride leaves)
  assert.equal(walksAsked({ ...answer([DIRECT]), from: a, to: z }).length, 2);
});

test('the nearest stop further away than the longest walk is said in the head of the list, with a sign (#449)', () => {
  const head = (data, more) => html(journeysHead(data, drawing(more)));
  const out = head(listFrom(860, [860], { mine: 860 }));
  assert.match(out, /<\/button><\/p><p class="farther"><svg class="icon"[^>]*><path[^>]*><\/path><\/svg><span>The nearest stop is a 14 min walk away\.<\/span><\/p>/);
  assert.ok(head(listFrom(860, [860], { mine: 860 }), words(de, 'de')).includes('<span>Die nächste Haltestelle ist 14 min zu Fuß entfernt.</span>'));
  assert.doesNotMatch(head(listFrom(186, [186], { mine: 186 })), /farther/);
  // (and where the nearest one has no connection, or none near enough has, how far one goes for them)
  const beyond = listFrom(186, [860], { mine: 186, settled: true });
  assert.ok(head(beyond).includes('</svg><span>The nearest stop with connections is a 14 min walk away.</span></p>'), head(beyond));
  assert.ok(head(beyond, words(de, 'de')).includes('<span>Die nächste Haltestelle mit Verbindungen ist 14 min zu Fuß entfernt.</span>'));
});

test('a rider within 30 m of where a ride leaves is there already, as a phone knows its place no better; and no connection from where they are walks as far as going all the way on foot', () => {
  const north = (metres) => ({ lat: 49.4500 + metres / 111_320, lon: 11.0600 });
  const walks = (metres) => fromPlace(answer([from(DIRECT, 0, north(metres))]), HERE, SET).connections[0].legs.map((leg) => leg.minutes ?? leg.line);
  assert.deepEqual([walks(29), walks(31)], [['RE 29'], [1, 'RE 29']]);
  // (the destination 186 m to the north: a ride from 400 m to the south is no help, one from next to them is)
  const near = fromPlace({ ...answer([from(DIRECT, 0, north(-400)), from(BUS_THEN_S1, 0, north(50))]), to: { name: 'Ziel', ...NEAR } }, HERE, SET);
  assert.deepEqual(near.connections.map(({ legs }) => legs.filter(({ kind }) => kind === 'ride').map(({ line }) => line)), [['10', 'S1']]);
});

test('a connection the rider cannot reach at their pace is not in the list; one that gets out of reach while they look stays, and says so, until it has left', () => {
  // (U1 at 13:50, 3 minutes away: to be reached until 13:47)
  const list = fromPlace(answer([from(connection(ride('U1', 'subway', '13:50', '13:58')), 0, NEAR)]), HERE, SET);
  const at = (now, seen) => connectionsShown({ ...list, seen }, now).length;
  assert.deepEqual([T('13:47') + 59, T('13:48')].map((now) => outOfReach(list.connections[0], now)), [false, true]);
  assert.deepEqual([at(T('13:47') + 59), at(T('13:48'))], [1, 0]);
  const seen = new Set(['U1-13:50 s-U1']);
  assert.deepEqual([at(T('13:48'), seen), at(T('13:50'), seen), at(T('13:51'), seen)], [1, 1, 0]);
  const out = html(journeyLists({ ...list, seen }, drawing({ now: T('13:48') })));
  assert.ok(out.includes('<span class="minutes tight" aria-hidden="true">tight</span>'), out);
  assert.ok(out.includes(' Tight. From Ab 13:50.</span>'), out);
  assert.ok(html(journeyLists({ ...list, seen }, drawing({ ...words(de, 'de'), now: T('13:48') }))).includes('>knapp</span>'));
  // (one from a stop goes as its walk begins, as before)
  assert.equal(outOfReach(WALK_THEN_S1, T('13:55')), false);
});

test('a connection that begins with a walk says when to set off, and in a third line where and when its first ride leaves', () => {
  const out = html(journeyLists(answer([WALK_THEN_S1]), drawing()));
  assert.ok(out.includes('<span class="when" aria-hidden="true">13:52 – 14:26 · 34 min · direct</span><span class="board" aria-hidden="true">from Ab 14:02</span><span class="minutes go" aria-hidden="true"><span class="in">leave in </span>15 min</span>'), out);
  assert.ok(out.includes('Leaves 13:52, arrives 14:26, 34 minutes, direct. Leave in 15 minutes. From Ab 14:02.</span>'), out);
  const german = (now) => html(journeyLists(answer([WALK_THEN_S1]), drawing({ ...words(de, 'de'), now })));
  assert.ok(german(T('13:37')).includes('<span class="board" aria-hidden="true">ab Ab 14:02</span><span class="minutes go" aria-hidden="true"><span class="in">los in </span>15 min</span>'), german(T('13:37')));
  assert.ok(german(T('13:52')).includes('<span class="minutes go" aria-hidden="true">jetzt los</span>'));
  // (one that begins with a ride has neither)
  assert.doesNotMatch(html(journeyLists(answer([DIRECT]), drawing())), /class="board"|minutes go/);
});

test('from where the rider is a list for a chosen time has what they reach setting out then, not now (#470)', () => {
  // (3 minutes away: the U1 of 18:02 is only caught by who sets out before 18:00)
  const both = answer([from(connection(ride('U1', 'subway', '18:00', '18:18')), 0, NEAR), from(connection(ride('U1', 'subway', '18:02', '18:20')), 0, NEAR), from(connection(ride('U1', 'subway', '18:12', '18:30')), 0, NEAR)], { when: LEAVE, since: LEAVE.at });
  const list = fromPlace(both, HERE, SET);
  const shown = (now, seen) => connectionsShown({ ...list, seen }, now).map((one) => one.departure);
  assert.deepEqual(shown(T('13:37')), [T('18:12')]);
  // (one it has shown stays as their position trembles, by a minute or two: 17:59 for 18:00; not from another place, 17:57)
  assert.deepEqual(shown(T('13:37'), new Set(['U1-18:00 s-U1', 'U1-18:02 s-U1'])), [T('18:02'), T('18:12')]);
  // (and once that time is there what they still reach, as ever)
  assert.deepEqual([shown(T('18:09')), shown(T('18:10'))], [[T('18:12')], []]);
  assert.ok(!html(journeyLists(list, drawing())).includes('18:02'));
});

test('from where the rider is, the start in the box is their location', () => {
  const out = html(journeysHead(fromPlace(answer([]), HERE, SET), drawing()));
  assert.ok(out.includes('aria-label="Start: My location, change" data-focus="start"><span class="here"></span><span class="name">My location</span>'), out);
});

test('an open connection from where the rider is begins at their location, with the walk from there, on the map as well', () => {
  const data = fromPlace(opened(from(DIRECT, 0, NEAR)), HERE, SET);
  const out = html(connectionTimeline(data, drawing()));
  assert.match(out, /^<ul class="rows connection"><li><div class="row stop own"><span class="rail"><span class="track down walk"><\/span><span class="here"><\/span><\/span><span class="time">14:07<\/span><span class="delay"><\/span><span class="name">My location<\/span><span class="platform"><\/span><\/div><\/li><li><div class="row walk"/);
  assert.match(html(connectionHead(data, drawing())), /<b><span class="in">leave in <\/span>30 min<\/b>/);
  // (out of reach while it is open: that, and not that it has left)
  const late = html(connectionHead(data, drawing({ now: T('14:08') })));
  assert.match(late, /<span class="alert">tight<\/span>/);
  assert.doesNotMatch(html(connectionHead(data, drawing({ now: T('14:12') }))), /tight/);
  // (and what makes it possible at all, until it leaves: from a stop that is said until the walk begins)
  const needed = (one, now) => html(connectionTimeline(one, drawing({ now }))).includes('You only make it because');
  const own = fromPlace(opened(from(connection(ride('S1', 'suburban', '13:43', '14:07', { late: 8 })), 0, FAR)), HERE, SET);
  const stop = opened(connection(walk(10, 790), ride('S1', 'suburban', '13:43', '14:07', { late: 8 })));
  assert.deepEqual([T('13:40'), T('13:45'), T('13:53')].map((now) => needed(own, now)), [true, true, false]);
  assert.deepEqual([T('13:40'), T('13:45')].map((now) => needed(stop, now)), [true, false]);
  const way = connectionWay({ ...data, rides: [{ path: [49, 11, 49.1, 11.1], stops: [{ lat: 49, lon: 11 }, { lat: 49.1, lon: 11.1 }] }] });
  assert.deepEqual(way.walks[0], [HERE, { lat: 49, lon: 11 }]);
});

// ---------- one of them, open ----------

/** What api/connection says of a connection: beside it each ride with its stops, from where one gets on to where one gets off. */
const opened = (one, stops = [], more = {}) => ({
  now: T('13:37'), from: { id: 'a', name: 'Nürnberg Plärrer', town: 'Nürnberg', modes: ['subway', 'tram', 'bus'], path: 'stop/a' }, to: { id: 'z', name: 'Erlangen', town: 'Erlangen', modes: ['bus', 'suburban'], path: 'stop/b' }, list: 'stop/a/to/b', path: 'stop/a/to/b/x',
  connection: one, ...more,
  rides: one.legs.filter((leg) => leg.kind === 'ride').map((leg, k) => ({ trip: leg.trip, realtime: true, cancelled: false, path: [], stops: [], ...stops[k] })),
});
const stopAt = (name, more = {}) => ({ station: name, name, town: 'Nürnberg', modes: ['bus'], platform: '', skipped: false, ...more });
/** A ride of an open connection: its two stops by their names, at which calls. */
const legOf = (line, mode, from, dep, until, arr, { calls = [3, 5], platform = '', ...more } = {}) => {
  const leg = ride(line, mode, dep, arr, more);
  return { ...leg, to: more.to ?? 'Ziel', from: { ...leg.from, station: from, name: from, platform, call: calls[0] }, until: { ...leg.until, station: until, name: until, call: calls[1] } };
};
/** The rows of a timeline as text: what is seen of each, a sign on its rail first (⚠ where it is tight, ✕ where it does not work), and what is said. */
const rowsOf = (nodes) => html(nodes).split('<li>').slice(1).map((row) => {
  const seen = row.replace(/<span[^>]* class="spoken"[^>]*>[^<]*<\/span>|<span class="spoken">[^<]*<\/span>/g, '').replace(/<svg[^>]*class="icon rail-sign (\w+)"[\s\S]*?<\/svg>/g, (_, what) => ({ tight: '⚠', failed: '✕' })[what]).replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/^\||\|$/g, '');
  return { kind: /class="row (\w+)/.exec(row)?.[1], seen, said: [...row.matchAll(/<span class="spoken">([^<]*)<\/span>/g)].map(([, text]) => text.replaceAll('&#39;', '’')).join('; ') };
});
const OPEN = connection(legOf('10', 'bus', 'Plärrer', '13:47', 'Steinbühl Bahnhof', '13:49', { twoKinds: true, calls: [3, 5], to: 'Dutzendteich' }), { kind: 'walk', from: { station: 'Steinbühl Bahnhof', name: 'Steinbühl Bahnhof' }, to: { station: 'Steinbühl', name: 'Steinbühl' }, metres: 20, minutes: 1 }, legOf('S1', 'suburban', 'Steinbühl', '13:43', 'Erlangen', '14:07', { late: 8, change: 1, calls: [10, 18], platform: '1', to: 'Bamberg' }));

test('an open connection as one timeline: where one gets on, the ride, where one gets off, the walk and the minutes to change after it', () => {
  const out = rowsOf(connectionTimeline(opened(OPEN), drawing(words(de, 'de'))));
  assert.deepEqual(out.map(({ kind, seen }) => [kind, seen]), [
    ['stop', '13:47|±0|Plärrer'],
    ['ride', 'Bus 10|→ Dutzendteich|2 Haltestellen · 2 min'],
    ['stop', '13:49|±0|Steinbühl Bahnhof'],
    ['walk', '1 min zu Fuß| · 20 m|danach 1 min zum Umsteigen'],
    ['stop', '13:51|13:43|+8|Steinbühl|Gl. 1'],
    ['ride', '⚠|S1|→ Bamberg|8 Haltestellen · 24 min|Nur zu schaffen, weil S1 mit 8 min Verspätung fährt'],
    ['stop', '14:15|14:07|+8|Erlangen'],
  ]);
  // (said without shortenings; a ride's button by what it opens)
  assert.equal(out[1].said, 'Bus 10 nach Dutzendteich, 2 Haltestellen, 2 Minuten');
  assert.equal(out[3].said, '1 Minute zu Fuß, 20 m, dann 1 Minute zum Umsteigen');
  assert.equal(out[5].said, 'S1 nach Bamberg, 8 Haltestellen, 24 Minuten, nur wegen der Verspätung zu schaffen');
});

test('the rows of an open connection open what they show: a ride its trip, a stop its departures, where one gets off those from the arrival', () => {
  const out = html(connectionTimeline(opened(OPEN), drawing()));
  assert.deepEqual([...out.matchAll(/<button type="button" class="row stop[^"]*" data-station="([^"]+)" data-call="(\d+)"(?: data-arrival="([^"]+)")?/g)].map(([, ...found]) => found), [
    ['Plärrer', '3', undefined], ['Steinbühl Bahnhof', '5', '10-13:47 5'], ['Steinbühl', '10', undefined], ['Erlangen', '18', 'S1-13:43 18'],
  ]);
  assert.deepEqual([...out.matchAll(/<button type="button" class="row ride[^"]*" data-ride="(\d)"/g)].map(([, k]) => k), ['0', '1']);
  // (past ones are greyed and open the stop from now)
  const later = html(connectionTimeline(opened(OPEN), drawing({ now: T('13:55') })));
  assert.deepEqual([...later.matchAll(/<button type="button" class="(row stop[^"]*)"[^>]*?(data-arrival)?[^>]*>/g)].map(([, name]) => name), ['row stop past', 'row stop past', 'row stop past', 'row stop']);
  assert.ok(!later.includes('data-arrival="10-13:47'), later);
  // (the ride one is on is not one to catch any more)
  assert.ok(!later.includes('You only make it because'), later);
});

test('a change at one stop: the minutes between the two rides in a row of their own; few of them, none, and in a vehicle that goes on as another line', () => {
  const change = (more) => rowsOf(connectionTimeline(opened(connection(legOf('U1', 'subway', 'A', '13:40', 'B', '13:50'), legOf('S1', 'suburban', 'B', '13:56', 'C', '14:20', more))), drawing({ change: 3 })));
  const gap = (more) => change(more).filter(({ kind }) => kind === 'change').map(({ seen, said }) => [seen, said]);
  assert.deepEqual(change({ change: 6 }).map(({ kind }) => kind), ['stop', 'ride', 'stop', 'change', 'stop', 'ride', 'stop']);
  assert.deepEqual(gap({ change: 6 }), [['6 min to change', '6 minutes to change']]);
  // (fewer than the rider wants, as once a train has got later)
  assert.deepEqual(gap({ change: 2 }), [['⚠|only 2 min to change', 'only 2 minutes to change']]);
  // (the words of a missed one in the colour of its sign)
  assert.match(html(connectionTimeline(opened(connection(legOf('U1', 'subway', 'A', '13:40', 'B', '13:50'), legOf('S1', 'suburban', 'B', '13:50', 'C', '14:20', { change: 0 }))), drawing())), /<span class="what"><span class="more alert">Connection missed<\/span><\/span>/);
  // (it leaves in the minute one is there, or before: the connection is missed, never "0 min")
  for (const minutes of [0, -4]) assert.deepEqual(gap({ change: minutes }), [['✕|Connection missed', '']], String(minutes));
  // (one stays in: one row for the stop, and no word of a change)
  assert.deepEqual(change({ change: null, rideOn: true }).map(({ kind, seen }) => [kind, seen.split('|').at(-1)]), [['stop', 'A'], ['ride', '2 stops · 10 min'], ['stop', 'B'], ['ride', '2 stops · 24 min'], ['stop', 'C']]);
});

test('a missed connection after a walk says so there, and nothing of being caught by a delay', () => {
  const legs = OPEN.legs.map((leg, k) => (k === 2 ? { ...leg, change: -1 } : k === 0 ? { ...leg, until: { ...leg.until, arrDelay: 180 } } : leg));
  const out = rowsOf(connectionTimeline(opened({ ...OPEN, legs }), drawing()));
  assert.equal(out[3].seen, '✕|1 min walk| · 20 m|Connection missed');
  assert.equal(out[3].said, '1 minute’s walk, 20 m, Connection missed');
  assert.equal(out[5].seen, 'S1|→ Bamberg|8 stops · 24 min');
  assert.match(html(connectionHead(opened({ ...OPEN, legs }), drawing())), /1 change · .*Connection missed/);
});

test('under way the row of where one is by now is the current step, for those who do not see which rows are grey', () => {
  const current = (now, one = OPEN) => html(connectionTimeline(opened(one), drawing({ now }))).split('<li>').slice(1).flatMap((row, k) => (row.includes('aria-current="step"') ? [k] : []));
  // (before it leaves there is none, on the bus the bus, on the way to the S1 the walk, then its stop, on it the S1, and none at the end)
  assert.deepEqual(['13:37', '13:48', '13:50', '13:55', '14:20'].map((at) => current(T(at))), [[], [1], [3], [5], []]);
  // (at a start on foot the walk)
  assert.deepEqual(current(T('13:55'), connection(walk(10, 790), legOf('S1', 'suburban', 'A', '14:02', 'B', '14:26'))), [1]);
});

test('a start on foot is a row of its own, with when one sets out; a walk at the end leads to the destination', () => {
  const one = connection(walk(10, 790), legOf('S1', 'suburban', 'Steinbühl', '14:02', 'Erlangen Süd', '14:26'), walk(4, 310));
  const out = rowsOf(connectionTimeline(opened(one), drawing()));
  assert.deepEqual(out.map(({ kind, seen }) => [kind, seen]), [
    ['stop', '13:52|Nürnberg Plärrer'],
    ['walk', '10 min walk| · 790 m'],
    ['stop', '14:02|±0|Steinbühl'],
    ['ride', 'S1|→ Ziel|2 stops · 24 min'],
    ['stop', '14:26|±0|Erlangen Süd'],
    ['walk', '4 min walk| · 310 m'],
    ['stop', '14:30|Erlangen'],
  ]);
});

test('without a delay reported a question mark while others have one; a ride that is cancelled and a stop it leaves out say so, and nothing is promised of the change', () => {
  const legs = [legOf('U1', 'subway', 'A', '13:40', 'B', '13:50', { late: null }), legOf('S1', 'suburban', 'B', '13:56', 'C', '14:20', { change: 6 })];
  const seen = (stops, more) => rowsOf(connectionTimeline(opened(connection(...legs), stops), drawing(more))).map((row) => row.seen);
  assert.equal(seen([])[0], '13:40|?|A');
  assert.equal(seen([], { live: false })[0], '13:40|A');
  const cancelled = seen([{}, { cancelled: true }]);
  assert.deepEqual([cancelled.length, cancelled[4]], [6, '✕|S1|→ Ziel|Trip cancelled']);
  const skipped = seen([{ stops: [stopAt('A'), stopAt('B', { skipped: true })] }]);
  assert.deepEqual([skipped.length, skipped[2]], [6, '✕|13:50|B|skipped']);
  // (as clear as the others, until the connection is over)
  const alert = (now) => /<span class="platform alert">skipped<\/span>/.test(html(connectionTimeline(opened(connection(...legs), [{ stops: [stopAt('A'), stopAt('B', { skipped: true })] }]), drawing({ now }))));
  assert.deepEqual([alert(T('13:37')), alert(T('15:00'))], [true, false]);
  assert.match(html(connectionHead(opened(connection(...legs), [{}, { cancelled: true }]), drawing())), /1 change · .*Trip cancelled/);
});

test('the stops of an open connection as the details of a trip have them: the kinds that call there, and the town where the way leads through more than one', () => {
  const stops = [{ stops: [stopAt('Rathaus', { modes: ['subway', 'bus'] }), stopAt('Bahnhof', { town: 'Fürth' })] }];
  const one = connection(legOf('U1', 'subway', 'Rathaus', '13:40', 'Bahnhof', '13:50'));
  const out = html(connectionTimeline(opened(one, stops), drawing({ favourite: (stop) => stop.name === 'Bahnhof' })));
  assert.ok(out.includes('<span class="name" title="Bahnhof"><span class="stop">Bahnhof</span><span class="town">Fürth</span></span>'), out);
  assert.match(out, /<circle data-mode="subway"[^>]*><\/circle><circle data-mode="bus"/);
  assert.ok(out.includes('stop-sign loved'), out);
  // (before the stops are there, from the list's own answer: the same rows, by what it says)
  assert.deepEqual(rowsOf(connectionTimeline({ ...opened(one), rides: undefined }, drawing())).map(({ kind }) => kind), ['stop', 'ride', 'stop']);
});

test('the rail of an open connection is one line from the first stop to the last: each ride in the colour of its kind, a walk dashed, and a change as well', () => {
  const tracks = (one, stops) => html(connectionTimeline(opened(one, stops), drawing())).split('<li>').slice(1).map((row) => [...row.matchAll(/<span class="track( up| down)?( walk)?( past)?"(?: data-mode="(\w+)")?>/g)].map(([, half, foot, , mode]) => `${half?.trim() ?? 'all'} ${foot ? 'walk' : mode}`));
  assert.deepEqual(tracks(OPEN), [['down bus'], ['all bus'], ['up bus', 'down walk'], ['all walk'], ['up walk', 'down suburban'], ['all suburban'], ['up suburban']]);
  assert.deepEqual(tracks(connection(legOf('U1', 'subway', 'A', '13:40', 'B', '13:50'), legOf('S1', 'suburban', 'B', '13:56', 'C', '14:20', { change: 6 }))), [['down subway'], ['all subway'], ['up subway', 'down walk'], ['all walk'], ['up walk', 'down suburban'], ['all suburban'], ['up suburban']]);
  // (also where there is no word of the minutes to change, before a ride that is cancelled; and none on foot in a vehicle that goes on)
  const [one, two] = [legOf('U1', 'subway', 'A', '13:40', 'B', '13:50'), legOf('S1', 'suburban', 'B', '13:56', 'C', '14:20', { change: 6 })];
  assert.deepEqual(tracks(connection(one, two), [{}, { cancelled: true }]), [['down subway'], ['all subway'], ['up subway', 'down walk'], ['up walk', 'down suburban'], ['all suburban'], ['up suburban']]);
  assert.deepEqual(tracks(connection(one, { ...two, change: null, rideOn: true })), [['down subway'], ['all subway'], ['up subway', 'down suburban'], ['all suburban'], ['up suburban']]);
});

test('what is wrong with an open connection has its sign on the rail, beside its words: a warning where it is tight, a cross where it does not work, one for each trouble', () => {
  const signs = (one, stops, more) => html(connectionTimeline(opened(one, stops), drawing({ change: 3, ...more }))).split('<li>').slice(1).flatMap((row) => { const sign = /<svg[^>]*class="icon rail-sign (\w+)"/.exec(row); return sign ? [`${/class="row (\w+)/.exec(row)[1]} ${sign[1]}`] : []; });
  const first = legOf('U1', 'subway', 'A', '13:40', 'B', '13:50');
  const then = (dep, more) => connection(first, legOf('S1', 'suburban', 'B', dep, 'C', '14:20', more));
  const onFoot = (more) => connection(first, walk(1), legOf('S1', 'suburban', 'B2', '13:56', 'C', '14:20', more));
  assert.deepEqual([signs(then('13:56', { change: 6 })), signs(then('13:52', { change: 2 })), signs(then('13:50', { change: 0 }))], [[], ['change tight'], ['change failed']]);
  assert.deepEqual([signs(onFoot({ change: 5 })), signs(onFoot({ change: 2 })), signs(onFoot({ change: -1 }))], [[], ['walk tight'], ['walk failed']]);
  // (only caught because it is late: at the ride, which says so; where the change is tight as well that has the one sign)
  assert.deepEqual([signs(then('13:50', { late: 6, change: 6 })), signs(then('13:50', { late: 2, change: 2 }))], [['ride tight'], ['change tight']]);
  // (the sign does not go over to the ride for the moment its delay is still said after it has left)
  assert.deepEqual([signs(then('13:50', { late: 2, change: 2 }), [], { now: T('13:52') + 10 }), signs(then('13:50', { late: 6, change: 6 }), [], { now: T('13:56') + 10 })], [[], ['ride tight']]);
  // (a ride that is cancelled; a stop that is left out, in place of its mark)
  assert.deepEqual([signs(then('13:56', { change: 6 }), [{}, { cancelled: true }]), signs(then('13:56', { change: 6 }), [{ stops: [stopAt('A'), stopAt('B', { skipped: true })] }])], [['ride failed'], ['stop failed']]);
  const out = html(connectionTimeline(opened(then('13:56', { change: 6 }), [{ stops: [stopAt('A'), stopAt('B', { skipped: true })] }]), drawing()));
  assert.equal((out.match(/class="stop-sign"/g) ?? []).length, 3);
  // (few minutes are no warning any more once it has left; a missed one is until the connection is over, then nothing is)
  assert.deepEqual([signs(then('13:52', { change: 2 }), [], { now: T('13:53') }), signs(then('13:50', { change: 0 }), [], { now: T('13:53') }), signs(then('13:50', { change: 0 }), [], { now: T('15:00') })], [[], ['change failed'], []]);
});

test('the head of an open connection: when it leaves and arrives, how long, how many changes and in how many minutes, with the sign where a delay is needed', () => {
  const head = (more, one = OPEN) => html(connectionHead(opened(one), drawing(more)));
  const ON_TIME = connection({ ...DIRECT.legs[0], from: { ...DIRECT.legs[0].from, depDelay: 0 } });
  const out = head();
  assert.ok(out.includes('<h1>13:47 – 14:15</h1>'), out);
  assert.match(out, /<p class="facts connection-facts"><span aria-hidden="true">28 min · 1 change · <svg class="icon sign"[\s\S]*?<\/svg><b><span class="in">in <\/span>10 min<\/b><\/span><span class="spoken">28 minutes, 1 change, you only make it because of the delay, in 10 minutes<\/span><\/p>/);
  // (beyond the hour, and under way, the sign has no minutes after it: its words then)
  assert.match(head({ now: T('12:00') }), /28 min · 1 change · <svg[\s\S]*<\/svg>you only make it because of the delay<\/span><span class="spoken">28 minutes, 1 change, you only make it because of the delay<\/span>/);
  assert.match(head({ now: T('13:48') + 40 }), /<\/svg>you only make it because of the delay<\/span>/);
  // (of a day to come, that day first: the time alone would be today's)
  assert.match(head({ now: T('20:00', 15) }), /<span aria-hidden="true">tomorrow · 28 min · 1 change · <svg[\s\S]*<span class="spoken">Tomorrow, 28 minutes, 1 change, you only/);
  assert.match(head({ now: T('20:00', 15) }, DIRECT), /<span aria-hidden="true">tomorrow · 15 min · direct<\/span><span class="spoken">Tomorrow, 15 minutes, direct<\/span>/);
  // (without anything to say after the changes: beyond the hour, and once it has left)
  assert.match(head({ now: T('12:00') }, ON_TIME), /<span aria-hidden="true">15 min · direct<\/span><span class="spoken">15 minutes, direct<\/span>/);
  assert.match(head({ now: T('13:48') + 40, change: 1 }, connection(DIRECT.legs[0])), /in <\/span>22 min/);
  assert.match(head({ now: T('14:12') }, DIRECT), /<span aria-hidden="true">15 min · direct<\/span>/);
});

// ---------- what the map and the page take of it ----------

/** An open connection with the places of its stops: from 49.0 on, a hundredth of a degree for each stop of a ride. */
const placed = (one) => {
  let lat = 49;
  const rides = one.legs.filter((leg) => leg.kind === 'ride').map((leg) => {
    lat += 0.1;
    const stops = [leg.from, leg.until].map((at, i) => stopAt(at.name, { station: at.station, lat: lat + i / 100, lon: 11 }));
    return { path: [lat, 11, lat + 0.005, 11.001, lat + 0.01, 11], stops };
  });
  const data = opened(one, rides);
  return { ...data, from: { ...data.from, lat: 49, lon: 11 }, to: { ...data.to, lat: 49.5, lon: 11 } };
};
const near = (points) => points.map((n) => Math.round(n * 1e4) / 1e4);

test('a connection is asked for by its rides: each by its trip and where one gets on and off', () => {
  assert.equal(ridesAsked(OPEN), '10-13:47.3.5,S1-13:43.10.18');
  assert.equal(ridesAsked(connection(walk(10), legOf('S1', 'suburban', 'A', '14:02', 'B', '14:26', { calls: [0, 2] }), walk(3))), 'S1-14:02.0.2');
  // (and the trips of what was asked for, for their vehicles: an id may have a full stop or a comma in it)
  assert.deepEqual(tripsAsked('10.TA.1_20261116.3.5,a,b_1_20261117.0.12'), ['10.TA.1_20261116', 'a,b_1_20261117']);
  assert.deepEqual(tripsAsked(''), []);
});

test('the title of an open connection: its day, when it leaves and arrives, from where to where', () => {
  const title = (lang) => connectionTitle(opened(OPEN), drawing(words(...lang)));
  // (the day as a date, today as well: the title goes with the link, which someone may open tomorrow, #477)
  assert.equal(title([de, 'de']), 'Mon 16 Nov, 13:47 – 14:15 von Nürnberg Plärrer nach Erlangen');
  assert.equal(title([en, 'en']), 'Mon 16 Nov, 13:47 – 14:15 from Nürnberg Plärrer to Erlangen');
  // (right to left the times stay as digits are written, the first on the left)
  assert.ok(title([ar, 'ar']).includes('Mon 16 Nov، \u206613:47 – 14:15\u2069'), JSON.stringify(title([ar, 'ar'])));
  // (with the town where the name does not say it, as the page the server sends has it)
  const data = opened(OPEN);
  assert.equal(connectionTitle({ ...data, to: { ...data.to, name: 'Bahnhof' } }, drawing(words(de, 'de'))), 'Mon 16 Nov, 13:47 – 14:15 von Nürnberg Plärrer nach Bahnhof, Erlangen');
});

const LINK = 'https://example.org/c/1mhddt9byd';
const ends = [{ stops: [stopAt('Plärrer'), stopAt('Steinbühl Bahnhof')] }, { stops: [stopAt('Steinbühl'), stopAt('Erlangen', { town: 'Erlangen' })] }];

test('the message that goes with the link of a connection (#477): all of it in a headline, and every ride with where one gets on and off', () => {
  const lines = (data, lang = [de, 'de'], more = {}) => connectionMessage(data, LINK, drawing({ ...words(...lang), ...more })).split('\n');
  // (planned, with the delay beside it where one is known; each stop with its town, where its name does not say it)
  assert.deepEqual(lines(opened(OPEN, ends)), [
    'Mon 16 Nov, 13:47 – 14:15 von Nürnberg Plärrer nach Erlangen', '28 min · 1 Umstieg', '',
    'Abfahrt 13:47 Plärrer, Nürnberg', 'Bus 10 nach Dutzendteich', 'Ankunft 13:49 Steinbühl Bahnhof, Nürnberg', '',
    '1 min zu Fuß', 'Abfahrt 13:43 +8 Steinbühl, Nürnberg, Gl. 1', 'S1 nach Bamberg', 'Ankunft 14:07 +8 Erlangen', '', LINK]);
  assert.deepEqual(lines(opened(OPEN, ends), [en, 'en']).slice(0, 8), ['Mon 16 Nov, 13:47 – 14:15 from Nürnberg Plärrer to Erlangen', '28 min · 1 change', '', 'Departure 13:47 Plärrer, Nürnberg', 'Bus 10 to Dutzendteich', 'Arrival 13:49 Steinbühl Bahnhof, Nürnberg', '', '1 min walk']);
  // (one that begins and ends on foot: when one sets out and is there, without the words of a vehicle)
  const s1 = legOf('S1', 'suburban', 'Steinbühl', '14:02', 'Erlangen', '14:26', { late: null, to: 'Bamberg' });
  const onFoot = connection(walk(10), s1, walk(5));
  assert.deepEqual(lines(opened(onFoot, [ends[1]])), [
    'Mon 16 Nov, 13:52 – 14:31 von Nürnberg Plärrer nach Erlangen', '39 min · ohne Umstieg', '',
    '13:52 Nürnberg Plärrer', '10 min zu Fuß', 'Abfahrt 14:02 Steinbühl, Nürnberg', 'S1 nach Bamberg', 'Ankunft 14:26 Erlangen', '5 min zu Fuß', '14:31 Erlangen', '', LINK]);
  // (the day is in the headline, and a new one where it begins)
  const overnight = connection(legOf('S1', 'suburban', 'A', '23:40', 'B', '23:50'), legOf('S2', 'suburban', 'B', '23:55', 'C', '00:14', { arrDay: 17, change: 5 }));
  assert.deepEqual(lines({ ...opened(overnight), rides: undefined }).filter((line) => /^A/.test(line)), ['Abfahrt 23:40 A', 'Ankunft 23:50 B', 'Abfahrt 23:55 B', 'Ankunft Mon 17 Nov, 00:14 C']);
  // (one stays in the vehicle that goes on under another name: nothing to get off or on for)
  const goesOn = connection(legOf('S1', 'suburban', 'A', '14:00', 'B', '14:10', { to: 'B' }), legOf('S2', 'suburban', 'B', '14:12', 'C', '14:20', { rideOn: true, to: 'C' }));
  assert.deepEqual(lines({ ...opened(goesOn), rides: undefined }).slice(3), ['Abfahrt 14:00 A', 'S1 nach B', 'Ankunft 14:10 B', 'S2 nach C', 'Ankunft 14:20 C', '', LINK]);
});

test('the message of a connection says what is wrong, in its headline and where it is wrong (#477)', () => {
  const said = (data) => connectionMessage(data, LINK, drawing(words(de, 'de'))).split('\n');
  assert.deepEqual(said(opened(OPEN, [{ ...ends[0], cancelled: true }, ends[1]])).slice(1, 7), ['28 min · 1 Umstieg · Fahrt fällt aus', '', 'Abfahrt 13:47 Plärrer, Nürnberg', 'Bus 10 nach Dutzendteich', 'Fahrt fällt aus', 'Ankunft 13:49 Steinbühl Bahnhof, Nürnberg']);
  assert.deepEqual(said(opened(OPEN, [ends[0], { stops: [ends[1].stops[0], { ...ends[1].stops[1], skipped: true }] }])).slice(-4), ['Ankunft 14:07 +8 Erlangen', 'Erlangen entfällt', '', LINK]);
  assert.deepEqual(said(opened(OPEN, [ends[0], { stops: [{ ...ends[1].stops[0], skipped: true }, ends[1].stops[1]] }])).slice(8, 10), ['Abfahrt 13:43 +8 Steinbühl, Nürnberg, Gl. 1', 'Steinbühl entfällt']);
  const missed = { ...OPEN, legs: OPEN.legs.map((leg, k) => (k === 2 ? { ...leg, change: -1 } : leg)) };
  // (without how long it takes, as the page has it: the two times are apart from each other then)
  assert.equal(said(opened(missed, ends))[1], '1 Umstieg · Anschluss verpasst');
  assert.deepEqual(said(opened(missed, ends)).slice(6, 10), ['', '1 min zu Fuß', 'Anschluss verpasst', 'Abfahrt 13:43 +8 Steinbühl, Nürnberg, Gl. 1']);
  // (of one that was kept, before its rides have come: what was last known)
  assert.equal(said({ ...opened(OPEN), rides: undefined, trouble: { what: 'cancelled' } })[1], '28 min · 1 Umstieg · Fahrt fällt aus');
});

test('the message of a connection right to left: each line by itself, with marks every program knows (#477)', () => {
  const all = connectionMessage(opened(OPEN, ends), LINK, drawing(words(ar, 'ar'))).split('\n');
  assert.equal(all.length, 13);
  assert.ok(!all.some((line) => /[\u2066-\u2069]/.test(line)), JSON.stringify(all));
  // (the time and its delay stay as digits are written, the delay after it)
  assert.ok(all[10].includes('\u200e14:07 +8\u200e'), JSON.stringify(all[10]));
  assert.equal(all[12], LINK);
});

test('a connection in short: its lines, as a rider says them, and when it leaves and arrives (#438)', () => {
  const said = (lang, all = [OPEN]) => connectionInShort(OPEN, all, drawing(words(...lang)));
  assert.equal(said([de, 'de']), 'Bus 10, dann S1 · 13:47 – 14:15');
  assert.equal(said([en, 'en']), 'Bus 10, then S1 · 13:47 – 14:15');
  // (with its kind where the list has the name in two, as its badge there)
  assert.equal(said([de, 'de'], [OPEN, connection(legOf('S1', 'bus', 'A', '14:02', 'B', '14:26'))]), 'Bus 10, dann S-Bahn S1 · 13:47 – 14:15');
});

test('the way of a connection on the map: each ride from where one gets on to where one gets off, and each walk between them', () => {
  const { rides, walks } = connectionWay(placed(OPEN));
  assert.deepEqual(rides.map(({ path, mode, stops }) => [near(path), mode, stops.map(({ station }) => station)]), [
    [[49.1, 11, 49.105, 11.001, 49.11, 11], 'bus', ['Plärrer', 'Steinbühl Bahnhof']],
    [[49.2, 11, 49.205, 11.001, 49.21, 11], 'suburban', ['Steinbühl', 'Erlangen']],
  ]);
  assert.deepEqual(walks.map((ends) => ends.map(({ lat }) => near([lat])[0])), [[49.11, 49.2]]);
  // (a walk at its start is from the stop one sets out from, one at its end to the one one goes to)
  const onFoot = connectionWay(placed(connection(walk(10), legOf('S1', 'suburban', 'A', '14:02', 'B', '14:26'), walk(3))));
  assert.deepEqual(onFoot.walks.map((ends) => ends.map(({ lat }) => near([lat])[0])), [[49, 49.1], [49.11, 49.5]]);
  // (along the footpaths, where the server says its way)
  const along = walk(3);
  along.path = [49.11, 11, 49.3, 11.2, 49.5, 11];
  assert.deepEqual(connectionWay(placed(connection(legOf('S1', 'suburban', 'A', '14:02', 'B', '14:26'), along))).walks, [[{ lat: 49.11, lon: 11 }, { lat: 49.3, lon: 11.2 }, { lat: 49.5, lon: 11 }]]);
  // (as the list has it, without its rides: nothing to draw yet)
  assert.deepEqual(connectionWay({ ...placed(OPEN), rides: undefined }), { rides: [], walks: [] });
});

test('what the map is put on as a connection opens: all of it, from where one sets out to where one arrives', () => {
  const [bus, train] = [[49.1, 11, 49.105, 11.001, 49.11, 11], [49.2, 11, 49.205, 11.001, 49.21, 11]];
  const box = (one) => { const all = near(wholeWay(one)), [lats, lons] = [0, 1].map((k) => all.filter((_, i) => i % 2 === k)); return [Math.min(...lats), Math.min(...lons), Math.max(...lats), Math.max(...lons)]; };
  const all = near(wholeWay(placed(OPEN)));
  for (const way of [bus, train]) assert.ok(all.join().includes(way.join()), all.join());
  // (with the two stops it is between, whose marks are beside where its rides stop there, or a walk away from it)
  assert.deepEqual(box(placed(OPEN)), [49, 11, 49.5, 11.001]);
  assert.deepEqual(box(placed(connection(walk(10), legOf('S1', 'suburban', 'A', '14:02', 'B', '14:26'), walk(3)))), [49, 11, 49.5, 11.001]);
  // (and the stops where one gets on and off, which can be beside the way)
  const beside = placed(OPEN);
  beside.rides[1].stops[1].lon = 11.02;
  assert.deepEqual(box(beside), [49, 11, 49.5, 11.02]);
  // (and the way of a walk, which can go round a lake)
  const round = placed(OPEN);
  round.connection = { ...round.connection, legs: round.connection.legs.map((leg) => (leg.kind === 'walk' ? { ...leg, path: [49.11, 11, 49.15, 10.9, 49.2, 11] } : leg)) };
  assert.deepEqual(box(round), [49, 10.9, 49.5, 11.001]);
});

test('the walk alone, where one gets there on foot as well, is a row to tap: the map shows it', () => {
  const out = html(journeyLists(answer([DIRECT], { walk: { minutes: 9, metres: 700 } }), drawing()));
  assert.match(out, /<button type="button" class="row journey walk-only" data-focus="walk">/);
});

// ---------- once it has run ----------

test('a connection opened after it has run says so, with a way to those from now; one that turned past while it was open does not', () => {
  const head = (more) => html(connectionHead(opened(OPEN), drawing({ now: T('14:20'), ...more })));
  assert.match(head({ ran: true }), /<p class="ran">This connection has already left\.<\/p><button type="button" class="retry from-now" data-focus="from-now">Show connections from now<\/button>/);
  assert.doesNotMatch(head(), /class="ran"|from-now/);
});

test('a connection that cannot be kept, opened from its address, leads to those from now; one of a list has the way back to it', () => {
  const head = (more, stops = [{}, { cancelled: true }], now = T('13:37')) => html(connectionHead(opened(OPEN, stops), drawing({ now, ...more })));
  assert.match(head({ alone: true }), /Trip cancelled[\s\S]*<button type="button" class="retry from-now" data-focus="from-now">Show connections from now<\/button>/);
  assert.doesNotMatch(head({ alone: true }), /class="ran"/);
  assert.doesNotMatch(head({}), /from-now/);
  // (nothing wrong, or over by now while it was open)
  assert.doesNotMatch(head({ alone: true }, []), /from-now/);
  assert.doesNotMatch(head({ alone: true }, [{}, { cancelled: true }], T('14:20')), /from-now/);
});

test('a connection that has run has every row past and no warnings: what did not work is said quietly', () => {
  // (the bus got there 5 minutes late, and the S1 had left on time)
  const missed = connection(legOf('10', 'bus', 'A', '13:47', 'B', '13:49', { late: 5 }), walk(1), legOf('S1', 'suburban', 'C', '13:53', 'D', '14:17', { change: -2 }));
  const at = (now, one = missed) => html(connectionHead(opened(one), drawing({ now }))) + html(connectionTimeline(opened(one), drawing({ now })));
  assert.match(at(T('13:37')), /class="[^"]*alert/);
  const after = at(T('14:20'));
  assert.doesNotMatch(after, /alert|class="icon (rail-)?sign/);
  assert.ok(after.includes('Connection missed'), after);
  assert.deepEqual([...after.matchAll(/class="row ([^"]*)"/g)].map(([, name]) => name).filter((name) => !name.includes('past')), []);
});

test('a connection has not run while its first ride, very late, is still to come: the last one arriving without the rider ends nothing', () => {
  // (the U3 40 minutes late: it leaves at 14:26, after the S1 has got to where one is going at 14:15)
  const one = connection(legOf('U3', 'subway', 'A', '13:46', 'B', '13:49', { late: 40 }), legOf('S1', 'suburban', 'B', '13:55', 'C', '14:15', { change: -34 }));
  assert.deepEqual(['13:37', '14:16', '14:29', '14:30'].map((at) => connectionOver(one, T(at))), [false, false, false, true]);
  // (with a walk at its end, once that is over)
  assert.deepEqual(['14:17', '14:19'].map((at) => connectionOver(connection(...OPEN.legs, walk(3)), T(at))), [false, true]);
  const head = (now) => html(connectionHead(opened(one), drawing({ now: T(now) })));
  // (and no duration, which would go backwards, or be one nobody can travel in)
  for (const at of ['13:37', '14:16']) assert.match(head(at), /<span aria-hidden="true">1 change · <span class="alert">[\s\S]*Connection missed<\/span><\/span><\/span><span class="spoken">1 change, Connection missed<\/span>/, at);
  assert.match(html(connectionTimeline(opened(one), drawing({ now: T('14:16') }))), /class="more alert"/);
  assert.doesNotMatch(html(connectionTimeline(opened(one), drawing({ now: T('14:35') }))), /alert/);
  assert.doesNotMatch(head('14:35'), /alert|min/);
});

test('the list in place of a connection that has run says when that left, whether it was shared or kept', () => {
  const head = (more) => html(journeysHead(answer([DIRECT]), drawing(more)));
  assert.match(head({ ran: T('13:47') }), /<p class="ran">The connection at 13:47 has already left\.<\/p>/);
  assert.doesNotMatch(head(), /class="ran"/);
});

// ---------- the list as a board (#438) ----------

/** The parts of a tree with a class, and their text: of a sign a mark. */
const partsOf = (node, name) => (typeof node === 'string' ? [] : [...(String(node.attrs.class ?? '').split(' ').includes(name) ? [node] : []), ...node.children.flatMap((child) => partsOf(child, name))]);
const textOf = (node) => (typeof node !== 'object' ? String(node) : node.tag === 'svg' ? (/\bsign\b/.test(node.attrs.class) ? '⚠' : '') : node.children.filter((child) => child.attrs?.class !== 'spoken').map(textOf).join(''));
const saidOf = (node) => (typeof node !== 'object' ? '' : node.attrs.class === 'spoken' ? node.children.map((child) => (typeof child === 'object' ? '' : child)).join('') : node.children.map(saidOf).join(''));
/** The rows of a board: what each part of them shows, null where it has none; of the line of a day its name. */
const boardOf = (nodes) => nodes.flatMap((node) => (node.tag === 'ul' ? node.children : [])).map((row) => {
  if (/^day\b/.test(row.attrs.class)) return textOf(row);
  const part = (name) => partsOf(row, name).map(textOf)[0] ?? null;
  return { way: partsOf(row, 'step').map(textOf), between: partsOf(row, 'between').map(textOf), times: part('times'), long: part('long'), minutes: part('minutes'), small: part('small'), first: part('first'), plan: partsOf(row, 'small').flatMap((node) => partsOf(node, 'plan')).map(textOf)[0] ?? null, why: part('why') };
});
const boardRow = (one, more, drawn) => boardOf(journeysBoard(answer([one].flat(), more), drawing(drawn)))[0];

test('a row of the board: the way, the times with how long it takes, in how many minutes it leaves, and below in small print the changes and what is to be known of it', () => {
  assert.deepEqual(boardRow(BUS_THEN_S1), {
    way: ['Bus 10', '1 min', 'S1+8⚠'], between: ['1 min'], times: '13:47 – 14:15', long: '28 min · 1 change', minutes: '⚠in 10 min',
    small: '1 change\u00a0· you only make it because of the delay', first: null, plan: null, why: 'you only make it because of the delay',
  });
  // (with a walk to another stop first: when the walk begins, from where and when the train leaves, and when to go)
  assert.deepEqual(boardRow(WALK_THEN_S1), {
    way: ['10 min', 'S1'], between: [], times: '13:52 – 14:26', long: '34 min · direct', minutes: 'leave in 15 min',
    small: 'from Ab 14:02\u00a0· direct', first: 'from Ab 14:02', plan: null, why: null,
  });
  assert.deepEqual(boardRow(DIRECT), { way: ['RE 29?'], between: [], times: '14:10 – 14:25', long: '15 min · direct', minutes: 'in 33 min', small: 'direct', first: null, plan: null, why: null });
});

test('a row of the board is said as one sentence, and what is seen is not: it is read, not tapped', () => {
  const nodes = journeysBoard(answer([BUS_THEN_S1]), drawing());
  const out = html(nodes);
  assert.ok(out.startsWith('<ul class="board-rows conns"><li class="conn"><span class="way" aria-hidden="true">'), out.slice(0, 120));
  assert.ok(!out.includes('<button'), out);
  assert.ok(out.endsWith('<span class="spoken">Bus 10, then 1 minute&#39;s walk, then S1 running 8 minutes late, you only make it because of the delay. Leaves 13:47, arrives 14:15, 28 minutes, 1 change. In 10 minutes.</span></li></ul>'), out.slice(-300));
  for (const row of nodes[0].children) for (const part of row.children) assert.ok(part.attrs['aria-hidden'] === 'true' || part.attrs.class === 'spoken', toHtml(part));
});

test('a train five minutes late or more has its planned time: beside the stop it leaves from, or by itself', () => {
  const late = (minutes, ...before) => boardRow(connection(...before, ride('S1', 'suburban', '14:02', '14:26', { late: minutes })));
  assert.deepEqual([late(8).small, late(8).plan], ['direct\u00a0· planned 14:02', 'planned 14:02']);
  // (on a narrow board, whose times stand below the way, after how long it takes)
  assert.deepEqual([late(8).long, late(8, walk(10)).long], ['24 min · direct · planned 14:02', '34 min · direct']);
  assert.deepEqual([late(5).plan, late(4).plan, late(-2).plan, late(null).plan], ['planned 14:02', null, null, null]);
  assert.deepEqual([late(8, walk(10)).small, late(8, walk(10)).first, late(8, walk(10)).plan], ['from Ab 14:10 (planned 14:02)\u00a0· direct', 'from Ab 14:10 (planned 14:02)', ' (planned 14:02)']);
});

test('beyond an hour a board says in hours and minutes how long it still is, in every language', async () => {
  const minutes = (now, one = DIRECT) => boardRow(one, {}, { now: T(now) }).minutes;
  assert.deepEqual([minutes('11:22'), minutes('12:10'), minutes('13:09'), minutes('13:10'), minutes('14:10')], ['in 2 h 48 min', 'in 2 h', 'in 1 h 1 min', 'in 60 min', 'now']);
  assert.equal(minutes('11:04', WALK_THEN_S1), 'leave in 2 h 48 min');
  // (the list says nothing there, as of a departure)
  assert.ok(html(journeyLists(answer([DIRECT]), drawing({ now: T('11:22') }))).includes('<span class="minutes" aria-hidden="true"></span>'));
  for (const [code] of LANGUAGES) {
    const texts = (await import(new URL(`../public/locales/${code}.js`, import.meta.url))).default;
    const { t } = words(texts, code);
    // (the minutes stand in the text as they stand alone, and are replaced there)
    for (const key of ['journeys.in', 'journeys.go']) assert.ok(t(key, { count: 48 }).includes(t('departures.minutes', { count: 48 })), `${code}: ${key} does not have the minutes as they are elsewhere: ${t(key, { count: 48 })}`);
  }
});

test('the head of the board: where to, from where, and the walk to the stop where the list starts at the rider', () => {
  const head = (more, drawn) => journeysBoardHead(answer([], more), drawing(drawn));
  assert.equal(html(head()), '<div class="panel-head board-head journeys"><div class="title-line"><h2>To Erlangen</h2><p class="sub">from Nürnberg Plärrer</p></div></div>');
  assert.equal(html(head({ to: { name: 'Rathaus', town: 'Fürth' }, home: 0 })), '<div class="panel-head board-head journeys"><div class="title-line"><h2>To Rathaus, Fürth</h2><p class="sub">from Nürnberg Plärrer</p></div></div>');
  assert.equal(textOf(head({ home: 9 })), 'To Erlangenfrom Nürnberg Plärrer · 9 min walk');
  assert.equal(saidOf(head({ home: 9 })), 'from Nürnberg Plärrer, 9 minutes\' walk');
  assert.ok(html(journeysBoardHead(answer([]), drawing(), { tag: 'p', attrs: { class: 'board-clock' }, children: ['13:37'] })).endsWith('<p class="board-clock">13:37</p></div>'));
});

test('from home a board counts the walk to the stop in when to leave, and where it decides whether a train can be caught; the times are those of the train', () => {
  const at = (dep, more) => connection(ride('S1', 'suburban', dep, '14:30', more));
  const home = (minutes, ...list) => fromHome(answer(list, { walk: { minutes: 9, metres: 700 } }), minutes);
  const rows = (minutes, ...list) => boardOf(journeysBoard(home(minutes, ...list), drawing()));
  const [first, ...others] = rows(9, at('13:45'), at('13:55'));
  assert.deepEqual(others, []);
  assert.deepEqual([first.way, first.times, first.long, first.minutes, first.first], [['S1'], '13:55 – 14:30', '35 min · direct', 'leave in 9 min', null]);
  assert.equal(home(9).home, 9);
  assert.equal(textOf(journeysBoardHead(home(9), drawing())), 'To Erlangenfrom Nürnberg Plärrer · 9 min walk');
  // (planned for 13:43 and 8 minutes late: 9 minutes away it is only caught because of that, 5 minutes away it is not)
  const late = at('13:43', { late: 8 });
  assert.deepEqual(rows(9, late).map(({ way, minutes, why }) => [way, minutes, why]), [[['S1+8⚠'], '⚠leave in 5 min', 'you only make it because of the delay']]);
  assert.deepEqual(rows(5, late).map(({ way, minutes, why }) => [way, minutes, why]), [[['S1+8'], 'leave in 9 min', null]]);
  // (a walk from the stop to another one is in the row, that from home before it is not)
  const [onFoot] = rows(9, WALK_THEN_S1);
  assert.deepEqual([onFoot.way, onFoot.between, onFoot.times, onFoot.minutes, onFoot.first], [['10 min', 'S1'], [], '13:52 – 14:26', 'leave in 6 min', 'from Ab 14:02']);
  // (nor said in it; the walk to the destination alone is one from the stop, which nobody goes to for that)
  const out = html(journeysBoard(home(9, at('13:55')), drawing()));
  assert.ok(out.includes('<span class="spoken">S1. Leaves 13:55, arrives 14:30, 35 minutes, direct. Leave in 9 minutes.</span>'), out);
  assert.ok(!out.includes('walk-only'), out);
  // (without a walk from home it is the answer as it came)
  const plain = answer([DIRECT]);
  assert.equal(fromHome(plain, null), plain);
});

test('from home a board has no connection that begins with a longer walk than the rider wants, and what the answer has beside it instead, as their list has (#438)', () => {
  // (from the stop 8 minutes from home a direct S1 is 9 minutes further on foot, for which the answer has the U1 and a change only beside the others)
  const s1 = connection(walk(9), ride('S1', 'suburban', '14:04', '14:26'));
  const re = connection(ride('RE29', 'regional', '14:01', '14:29'));
  const u1 = connection(ride('U1', 'subway', '13:54', '14:09'), ride('S1', 'suburban', '14:14', '14:26'));
  // (and one that the RE29 beats: it leaves later, arrives as soon and needs no change)
  const slow = connection(ride('34', 'bus', '13:53', '14:09'), ride('S1', 'suburban', '14:14', '14:29'));
  const ways = (list, longest) => boardOf(journeysBoard(fromHome(answer(list, { also: [u1, slow] }), 8, longest), drawing())).map(({ times }) => times);
  assert.deepEqual(ways([s1, re], 10), ['13:54 – 14:26', '14:01 – 14:29']);
  // (17 minutes are not too far for this one: then the one that leaves later, as from the stop)
  assert.deepEqual(ways([s1, re], 20), ['13:55 – 14:26', '14:01 – 14:29']);
  // (all of the list are further, but not what is beside it: that, in the order one leaves)
  assert.deepEqual(ways([s1], 10), ['13:53 – 14:29', '13:54 – 14:26']);
  // (where all are further, better those than none)
  assert.deepEqual(boardOf(journeysBoard(fromHome(answer([s1]), 8, 10), drawing())).map(({ times }) => times), ['13:55 – 14:26']);
});

test('from where the rider is a board says the walk to its stop in the head, and in the row only one to another stop', () => {
  const start = { id: 's-S1', name: 'Nürnberg Plärrer', town: 'Nürnberg', ...NEAR };
  const list = fromPlace({ ...answer([from(connection(ride('S1', 'suburban', '13:55', '14:30')), 0, NEAR), from(connection(ride('U1', 'subway', '13:58', '14:40')), 0, FAR)], { from: start }) }, HERE, SET);
  assert.equal(list.home, 3);
  assert.equal(textOf(journeysBoardHead(list, drawing())), 'To Erlangenfrom Nürnberg Plärrer · 3 min walk');
  // (the U1 leaves another stop, a walk of 10 minutes from the rider: one sets off for it first)
  assert.deepEqual(boardOf(journeysBoard(list, drawing())).map(({ way, times, minutes, first }) => [way, times, minutes, first]), [
    [['10 min', 'U1'], '13:48 – 14:40', 'leave in 11 min', 'from Ab 13:58'],
    [['S1'], '13:55 – 14:30', 'leave in 15 min', null],
  ]);
});

test('a board has the walk alone first where the destination is that close, and each day to come under its name', () => {
  const near = journeysBoard(answer([DIRECT], { walk: { metres: 510, minutes: 7 } }), drawing());
  assert.match(html(near), /^<ul class="board-rows conns"><li class="conn walk-only"><svg[^>]*><path[^>]*><\/path><\/svg><span aria-hidden="true"><b>7 min walk<\/b> · 510 m<\/span><span class="spoken">7 minutes&#39; walk, 510 m<\/span><\/li><li class="conn">/);
  const days = boardOf(journeysBoard(answer([DIRECT, connection(ride('R1', 'regional', '07:10', '08:00', { day: 17 })), connection(ride('R1', 'regional', '07:40', '08:00', { day: 17 }))]), drawing()));
  assert.deepEqual(days.map((row) => row.times ?? row), ['14:10 – 14:25', 'tomorrow', '07:10 – 08:00', '07:40 – 08:00']);
  // (that of the time the row says: a train of 00:04 is one of tomorrow, also where one leaves home for it before midnight; where the row
  // begins with the walk, it is that of the walk)
  const night = [connection(ride('S1', 'suburban', '23:50', '23:59')), connection(ride('S1', 'suburban', '00:04', '00:40', { day: 17 }))];
  const late = drawing({ now: T('23:35') });
  assert.deepEqual(boardOf(journeysBoard(fromHome(answer(night), 9), late)).map((row) => row.times ?? row), ['23:50 – 23:59', 'tomorrow', '00:04 – 00:40']);
  const afoot = night.map((one) => ({ ...one, legs: [{ kind: 'walk', own: true, minutes: 9, metres: 700 }, ...one.legs] }));
  assert.deepEqual(boardOf(journeysBoard({ ...answer(afoot), place: HERE }, late)).map((row) => row.times ?? row), ['23:41 – 23:59', '23:55 – 00:40']);
});

test('a wall starts the connections from where the rider is at the stop most of them begin at, with the minutes they walk to it (#438)', () => {
  const by = (stop, minutes, dep = '14:10') => ({ ...connection(ride('S1', 'suburban', dep, '14:30')), start: `stop/${stop}`, legs: [...(minutes ? [{ kind: 'walk', own: true, minutes }] : []), ride('S1', 'suburban', dep, '14:30')] });
  const start = (...connections) => homeStart({ ...answer(connections), home: 5 }, T('13:37'));
  // (the nearest stop is only where the search began: to the U-Bahn it is 8 minutes, and not the 5 to that stop and 7 from there)
  assert.deepEqual(start(by('c/2', 8), by('c/2', 7), by('a', 5)), { path: 'stop/c/2/to/b', home: 8 });
  assert.deepEqual(start(by('c', 8), by('a', 5), by('a', 5)), { path: 'stop/a/to/b', home: 5 });
  // (as many: that of the list, where it is one of them)
  assert.deepEqual([start(by('c', 8), by('a', 5)).path, start(by('c', 8), by('d', 3)).path], ['stop/a/to/b', 'stop/c/to/b']);
  // (right beside the stop; and those that cannot be reached any more do not count, nor is there another stop where there are none)
  assert.deepEqual(start(by('c', 0)), { path: 'stop/c/to/b', home: 0 });
  assert.deepEqual(start(by('c', 20, '13:45'), by('c', 20, '13:46'), by('a', 5)), { path: 'stop/a/to/b', home: 5 });
  assert.deepEqual([start(), start({ ...by('c', 8), start: undefined })], Array(2).fill({ path: 'stop/a/to/b', home: 5 }));
});

test('a board without rows says why, alone in their place, and nothing on it is a button', () => {
  const alone = (more, drawn, list = []) => html(journeysBoard(answer(list, more), drawing(drawn)));
  // (all have left, and the server has no time for the next ones: that, not that they load)
  assert.match(alone({ later: T('15:00') }, { busy: 'again' }), /<p class="panel-empty busy alone">[^<]+again[^<]*<\/p>/);
  assert.equal(alone({ later: null }), '<p class="panel-empty none alone">No connections to Erlangen found in the next 24 hours.</p>');
  // (all have left, and the later ones are on their way)
  assert.equal(alone({}), '<p class="panel-empty alone">Loading …</p>');
  assert.equal(alone({}, { lost: true }), '<p class="panel-empty when-back alone">More connections once back online.</p>');
  // (asked for with other minutes to change: never those for the old ones, as if they were its)
  assert.equal(alone({}, { lost: true, waiting: true }, [DIRECT]), '<p class="panel-empty alone">Offline right now – loads once back online.</p>');
  assert.equal(alone({}, { waiting: true, busy: 'again' }, [DIRECT]), '<p class="panel-empty busy alone">Lots of people are searching right now. Trying again shortly …</p>');
  assert.ok(alone({}, { waiting: true }, [DIRECT]).startsWith('<ul class="board-rows conns waiting" aria-busy="true"><li class="conn">'));
  // (rows held while the connection is lost: that more come after them)
  assert.ok(alone({}, { lost: true }, [DIRECT]).endsWith('</ul><p class="panel-empty when-back">More connections once back online.</p>'));
  assert.ok(![alone({ later: null }), alone({}, { lost: true }), alone({}, { waiting: true, lost: true }, [DIRECT]), alone({}, {}, [DIRECT, BUS_THEN_S1])].some((out) => out.includes('<button')));
});
