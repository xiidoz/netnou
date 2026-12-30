// The planned connections a visitor keeps with the bookmark (public/saved.js,
// #476): what is kept of them in the browser, how each stands, which is the
// next, and when one goes by itself.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { t as translate } from '../public/i18n.js';
import de from '../public/locales/de.js';
import en from '../public/locales/en.js';
import { connectionHead, journeyLists, ridesAsked, toHtml } from '../public/panel.js';
import { askedAnew, foundIn, inOrder, isSaved, keptOn, namesMatch, nextSaved, onCard, refreshed, safariForgets, savedFound, savedFrom, savedItem, savedLine, savedLists, savedNext, SOON_S, stateOf, withSaved } from '../public/saved.js';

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

// ---------- how they are drawn ----------

const words = { de, en };
const daysTo = (at, now) => Math.floor(at / 86_400) - Math.floor(now / 86_400);
const drawing = (now, more = {}, lang = 'de') => ({
  t: (key, params) => translate(key, params, words[lang]), lang, time: (at) => new Date(at * 1000).toISOString().slice(11, 16), day,
  night: (at) => day(at - 5 * 3600), dayNear: (at, from) => (daysTo(at, from) === 0 ? null : daysTo(at, from) === 1 ? 'morgen' : `am ${new Date(at * 1000).getUTCDate()}.`), dayAhead: (at) => day(at), now, live: true, staleS: 120, ...more,
});
const html = (nodes) => [nodes].flat().map(toHtml).join('');
/** What is seen of a drawing, without what is only spoken; and what a screen reader hears of it. */
const seen = (nodes) => html(nodes).replace(/<span class="spoken">.*?<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const spoken = (nodes) => [...html(nodes).matchAll(/<span class="spoken">(.*?)<\/span>/g)].map(([, text]) => text);
const known = (item, now) => ({ ...item, now, realtimeAt: now });

test('the list has them by day, each with where it goes above its row, as connections have everywhere', () => {
  const now = T('09:20');
  const [today, late, tomorrow, later] = saved(answer([ride('S1', '09:34', '10:51', { late: 3 })]), answer([ride('S1', '12:34', '13:51')]), answer([ride('S1', '09:34', '10:51', { on: 17 })]), answer([ride('S1', '09:34', '10:51', { on: 19 })]));
  const lists = savedLists([later, tomorrow, late, known(today, now)], drawing(now));
  assert.deepEqual(lists.map(({ tag }) => tag), ['h2', 'ul', 'h2', 'ul', 'h2', 'ul']);
  assert.deepEqual(lists.filter(({ tag }) => tag === 'h2').map(seen), ['Heute', 'Morgen', 'Am 19.']);
  assert.deepEqual(lists.filter(({ tag }) => tag === 'ul').map(({ children }) => children.length), [2, 1, 1]);
  // (the time as it leaves now, as in every list of connections; in how many minutes only within the hour)
  assert.equal(seen(lists[1].children[0]), 'Nürnberg Plärrer → Erlangen S1 +3 09:37 – 10:54 · 1 h 17 min · ohne Umstieg in 17 min');
  assert.equal(seen(lists[1].children[1]), 'Nürnberg Plärrer → Erlangen S1 12:34 – 13:51 · 1 h 17 min · ohne Umstieg');
  assert.match(html(lists[1].children[0]), new RegExp(`<button type="button" class="row journey" data-saved="${today.path}" data-focus="saved ${today.path}">`));
  assert.equal(spoken(lists[1].children[0])[0], 'Ab Nürnberg Plärrer, nach Erlangen. S1 mit 3 Minuten Verspätung. Ab 09:37, an 10:54, 1 Stunde 17 Minuten, ohne Umstieg. In 17 Minuten.');
  assert.deepEqual(savedLists([], drawing(now)), []);
});

test('each says how it stands: what is wrong in place of nothing, what is over or gone quietly and without minutes', () => {
  const now = T('09:20');
  const at = (more, legs = [ride('S1', '09:34', '10:51')]) => ({ ...known(savedItem(answer(legs)), now), ...more });
  const row = (item, when = now) => savedLists([item], drawing(when))[1].children[0];
  assert.match(seen(row(at({ trouble: 'missed' }))), /ohne Umstieg Anschluss verpasst in 14 min$/);
  assert.match(seen(row(at({ trouble: 'skipped', troubleAt: 'Erlangen' }))), /ohne Umstieg Erlangen entfällt in 14 min$/);
  // (nobody leaves in 14 minutes with a train that does not run)
  assert.match(seen(row(at({ trouble: 'cancelled' }))), /ohne Umstieg Fahrt fällt aus$/);
  assert.match(html(row(at({ trouble: 'cancelled' }))), /<span class="stands alert"/);
  const gone = row(at({ gone: true }));
  assert.match(seen(gone), /ohne Umstieg Nicht mehr im Fahrplan$/);
  assert.match(html(gone), /^<li class="past">/);
  // (it opens the connections around its time, where it has no bookmark: so that is in its row)
  assert.match(html(gone), new RegExp(`<button type="button" class="unsave" data-unsave="stop/[^"]+" data-focus="unsave stop/[^"]+" aria-label="Nicht mehr merken" title="Nicht mehr merken">`));
  assert.doesNotMatch(html(row(at({}))), /unsave/);
  const over = row(at({}), T('11:00'));
  assert.match(seen(over), /ohne Umstieg Schon gefahren$/);
  assert.match(html(over), /^<li class="past">/);
  assert.match(spoken(over)[0], /ohne Umstieg\. Schon gefahren\.$/);
  // (under way: it has left, and nothing says in how many minutes)
  assert.match(seen(row(at({}), T('10:00'))), /ohne Umstieg Schon gefahren$/);
});

test('delays that were last heard of a while ago are drawn as such, and none is promised where none can be known', () => {
  const now = T('09:20');
  const item = savedItem(answer([ride('S1', '09:34', '10:51', { late: 3 })]));
  const row = (one, more) => html(savedLists([one], drawing(now, more))[1].children[0]);
  assert.match(row({ ...item, now: now - 100, realtimeAt: now - 100 }), /^<li>/);
  assert.match(row({ ...item, now: now - 130, realtimeAt: now - 130 }), /^<li class="stale">/);
  // (within the hour one without a reported delay has the "?" of the map, where delays came in; not before, nor without them)
  const [soon, later] = saved(answer([ride('S1', '09:34', '10:51')]), answer([ride('S1', '12:34', '13:51')]));
  assert.match(row(known(soon, now)), /class="flag" data-delay="none">\?</);
  assert.doesNotMatch(row({ ...soon, now, realtimeAt: null }), /flag/);
  assert.doesNotMatch(row(known(later, now)), /flag/);
});

test('the header card says when the next one leaves with its delay, where it goes and in how many minutes', () => {
  const now = T('09:23');
  const item = known(savedItem(answer([ride('S1', '09:34', '10:51', { late: 3 })])), now);
  const card = savedNext(item, drawing(now));
  assert.equal(seen(card), '09:34 +3 – 10:51 +3 Nach Erlangen in 14 min');
  assert.match(html(card), new RegExp(`^<button type="button" class="saved-next" data-saved="${item.path}"`));
  assert.equal(spoken(card)[0], 'Gemerkte Verbindungen. Heute 09:34 nach Erlangen. S1 mit 3 Minuten Verspätung. In 14 Minuten.');
  assert.equal(seen(savedNext({ ...item, trouble: 'missed' }, drawing(now))), '09:34 +3 – 10:51 +3 Anschluss verpasst · Nach Erlangen in 14 min');
  assert.equal(seen(savedNext({ ...item, trouble: 'cancelled' }, drawing(now))), '09:34 +3 – 10:51 +3 Fahrt fällt aus · Nach Erlangen');
  // (on time, on its way, and more than an hour ahead)
  const [plain] = saved(answer([ride('S1', '09:34', '10:51', { late: 0 })]));
  assert.equal(seen(savedNext(known(plain, now), drawing(now))), '09:34 – 10:51 Nach Erlangen in 11 min');
  assert.equal(seen(savedNext(known(plain, T('10:00')), drawing(T('10:00')))), '09:34 – 10:51 Nach Erlangen');
  assert.equal(seen(savedNext(known(plain, T('08:00')), drawing(T('08:00')))), '09:34 – 10:51 Nach Erlangen');
  assert.match(html(savedNext({ ...item, now: now - 300 }, drawing(now))), /class="saved-next stale"/);
  // (one that begins with a walk: when to set off)
  const walk = { kind: 'walk', from: { name: 'X' }, to: { name: 'Ab' }, metres: 300, minutes: 4 };
  assert.equal(seen(savedNext(known(savedItem(answer([walk, ride('S1', '09:34', '10:51', { late: 3 })])), now), drawing(now))), '09:30 +3 – 10:51 +3 Nach Erlangen los in 10 min');
});

test('the row of the search names the next one with its day', () => {
  const now = T('09:20');
  const [today, tomorrow] = saved(answer([ride('S1', '09:34', '10:51', { late: 3 })]), answer([ride('S1', '10:34', '11:51', { on: 17 })]));
  assert.equal(seen(savedLine([tomorrow, known(today, now)], drawing(now))), 'Gemerkte Verbindungen Heute 09:34 +3 nach Erlangen');
  assert.equal(seen(savedLine([tomorrow], drawing(now))), 'Gemerkte Verbindungen Morgen 10:34 nach Erlangen');
  assert.equal(seen(savedLine([{ ...known(today, now), trouble: 'cancelled' }], drawing(now))), 'Gemerkte Verbindungen Fahrt fällt aus · Heute 09:34 +3 nach Erlangen');
  // (all of today are over: only what the row opens)
  assert.equal(seen(savedLine([today], drawing(T('12:00')))), 'Gemerkte Verbindungen');
  assert.equal(seen(savedLine([tomorrow], drawing(now, {}, 'en'))), 'Saved connections Morgen 10:34 to Erlangen');
});

test('a stop whose name does not say its town has it with it, in the list as on the card', () => {
  const now = T('09:20');
  const item = known(savedItem({ ...answer([ride('S1', '09:34', '10:51')]), to: { ...ERLANGEN, name: 'Bahnhof', town: 'Erlangen' } }), now);
  assert.match(seen(savedLists([item], drawing(now))[1]), /^Nürnberg Plärrer → Bahnhof, Erlangen S1/);
  assert.match(seen(savedNext(item, drawing(now))), /Nach Bahnhof, Erlangen/);
});

test('a kept connection has its bookmark in the list it was found in too, beside its lines', () => {
  const legs = [ride('S1', '09:34', '10:51')];
  const data = { ...answer(legs), path: 'stop/a/to/b', connections: [{ ...answer(legs).connection, path: 'stop/a/to/b/x' }, { ...answer([ride('S2', '09:44', '10:55')]).connection, path: 'stop/a/to/b/y' }], walk: null, later: null };
  const [list] = journeyLists(data, drawing(T('09:20'), { change: 1, walk: 10, saved: (path) => path === 'stop/a/to/b/x' }));
  const [kept, other] = list.children.map(html);
  assert.match(kept, /<span class="way" aria-hidden="true">.*<span class="kept"><svg/);
  assert.match(kept, /In 14 Minuten\. Gemerkt\./);
  assert.doesNotMatch(other, /class="kept"|Gemerkt/);
});

test('one that has left says so while it runs, unless there is more to say of it; the card does not', () => {
  const now = T('10:00');
  const [item] = saved(answer([ride('S1', '09:34', '10:51', { late: 3 })]));
  const list = savedLists([known(item, now)], drawing(now));
  assert.match(seen(list), /ohne Umstieg Schon gefahren$/);
  assert.match(html(list), /<li class="past">/);
  assert.match(html(list), /\+3/);
  assert.match(seen(savedLists([{ ...known(item, now), trouble: 'missed' }], drawing(now))), /ohne Umstieg Anschluss verpasst$/);
  assert.equal(seen(savedFound(known(item, now), drawing(now))), 'Nürnberg Plärrer → Erlangen Schon gefahren · Heute 09:34 +3');
  assert.doesNotMatch(html(savedNext(known(item, now), drawing(now))), /Schon gefahren/);
  // (not before its first ride does, where it begins with a walk)
  const [walked] = saved(answer([{ kind: 'walk', from: { station: 'x', name: 'X' }, to: { station: 'a', name: 'Ab' }, metres: 600, minutes: 9 }, ride('S1', '10:05', '10:51')]));
  assert.doesNotMatch(seen(savedLists([known(walked, now)], drawing(now))), /Schon gefahren/);
});

test('the day beside a planned time is the day of that, however late it leaves', () => {
  const now = T('23:30');
  const [item] = saved(answer([ride('S1', '23:55', '00:51', { late: 10, off: 17 })]));
  assert.equal(seen(savedLine([known(item, now)], drawing(now))), 'Gemerkte Verbindungen Heute 23:55 +10 nach Erlangen');
  assert.match(spoken(savedNext(known(item, now), drawing(now)))[0], /Heute 23:55 nach Erlangen/);
  // (in the list the times are as they are now, and the day with them)
  assert.match(seen(savedLists([known(item, now)], drawing(now))), /^Morgen .*00:05 – 01:01/);
});

test('a time no calendar has is no time: what was written by hand cannot stop the page', () => {
  const [item] = saved(answer([ride('S1', '09:34', '10:51')]));
  const [leg] = item.connection.legs;
  const kept = (more) => savedFrom([more]).length;
  assert.equal(kept(item), 1);
  assert.deepEqual([kept({ ...item, now: 1e18 }), kept({ ...item, connection: { ...item.connection, legs: [{ ...leg, from: { ...leg.from, dep: 1e18 } }] } }), kept({ ...item, connection: { ...item.connection, legs: [{ ...leg, until: { ...leg.until, arrDelay: 1e300 } }] } })], [0, 0, 0]);
  assert.equal(savedFrom([{ ...item, realtimeAt: 1e18 }])[0].realtimeAt, null);
});

test('two that a new timetable has made one are kept once, where the one asked for was', () => {
  const [first, second, third] = saved(answer([ride('S1', '09:34', '10:51')]), answer([ride('S1', '10:34', '11:51')]), answer([ride('S1', '12:34', '13:51')]));
  assert.deepEqual(refreshed([first, second, third], second.path, third).map(({ path }) => path), [first.path, third.path]);
});

test('typing finds the kept ones by where they go from and to, in the order they leave', () => {
  const now = T('09:20');
  const [late, early] = saved(answer([ride('S1', '12:34', '13:51')]), answer([ride('S1', '09:34', '10:51')]));
  const other = { ...early, path: 'stop/x', to: { ...ERLANGEN, name: 'Bahnhof', town: 'Rothenburg ob der Tauber' } };
  assert.deepEqual(foundIn([late, other, early], 'erl').map(({ path }) => path), [early.path, late.path]);
  assert.deepEqual(foundIn([late, other, early], 'rothen').map(({ path }) => path), ['stop/x']);
  assert.deepEqual(foundIn([late, other, early], ' '), []);
  assert.equal(seen(savedFound({ ...early, now }, drawing(now))), 'Nürnberg Plärrer → Erlangen Heute 09:34 ?');
  assert.equal(seen(savedFound({ ...early, now, gone: true }, drawing(now))), 'Nürnberg Plärrer → Erlangen Nicht mehr im Fahrplan · Heute 09:34');
});

// ---------- asked anew ----------

/** A server that has these answers, and what it was asked. */
const serverOf = (answers) => {
  const asked = [];
  const from = (which) => async (...what) => {
    asked.push([which, ...what]);
    return answers[which].shift();
  };
  return { asked, ask: { connection: from('connection'), address: from('address') } };
};
const OK = (data) => ({ status: 200, data });

test('asked anew by its rides, one is kept as the server has it now, with what is known of a missed change', async () => {
  const [item] = saved(answer([ride('S1', '09:34', '10:51')]));
  const now = answer([ride('S1', '09:34', '10:51', { late: 3 })], { now: T('09:20') });
  const { asked, ask } = serverOf({ connection: [OK(now)] });
  assert.deepEqual(await askedAnew(item, ask), savedItem(now));
  assert.deepEqual(asked, [['connection', ridesAsked(item.connection), item.from, item.to]]);
  // (what missing the change means, where the server had no time to look for it)
  const known = { ...item, connection: { ...item.connection, legs: [{ ...item.connection.legs[0], stranded: { arrival: T('12:51') } }] } };
  assert.deepEqual((await askedAnew(known, serverOf({ connection: [OK(now)] }).ask)).connection.legs[0].stranded, { arrival: T('12:51') });
});

test('after a new timetable one is looked for by its address: with other rides, gone, or as it was where it has run', async () => {
  const [item] = saved(answer([ride('S1', '09:34', '10:51')]));
  const anew = answer([{ ...ride('S1', '09:34', '10:51'), trip: 'other_20261116' }], { now: T('09:20') });
  const none = { status: 404, data: null };
  const found = { type: 'connection', from: PLAERRER, to: ERLANGEN, rides: 'other_20261116.0.3', path: item.path };
  const first = serverOf({ connection: [none, OK(anew)], address: [OK(found)] });
  assert.deepEqual(await askedAnew(item, first.ask), savedItem(anew));
  assert.deepEqual(first.asked.slice(1), [['address', item.path], ['connection', 'other_20261116.0.3', PLAERRER, ERLANGEN]]);
  // (the ids of trips are given anew: those rides may be of another connection by now)
  const reused = serverOf({ connection: [OK({ ...anew, path: 'stop/a/to/b/2026-11-16/0934-s2/a/b' }), OK(anew)], address: [OK(found)] });
  assert.deepEqual(await askedAnew(item, reused.ask), savedItem(anew));
  // (the address leads to the connections around it: it is not in the timetable; or it has left, which its time says)
  const list = { type: 'journeys', from: PLAERRER, to: ERLANGEN, path: 'stop/a/to/b' };
  assert.deepEqual(await askedAnew(item, serverOf({ connection: [none], address: [OK(list)] }).ask), { ...item, gone: true });
  assert.equal(await askedAnew(item, serverOf({ connection: [none], address: [OK({ ...list, ran: T('09:34') })] }).ask), null);
  // (nor one of whose stops is not there any more)
  assert.deepEqual(await askedAnew(item, serverOf({ connection: [none], address: [none] }).ask), { ...item, gone: true });
  // (one that was gone may be back with the next timetable)
  const back = serverOf({ connection: [OK(anew)], address: [OK(found)] });
  assert.deepEqual(await askedAnew({ ...item, gone: true }, back.ask), savedItem(anew));
  assert.equal(back.asked[0][0], 'address');
});

test('one kept by its address of before #477 moves to its short one by itself', async () => {
  const data = answer([ride('S1', '09:34', '10:51')]);
  const old = { ...savedItem(data), path: 'stop/nuernberg-plaerrer/to/erlangen/2026-11-16/0934-s1/nuernberg-plaerrer/erlangen' };
  const short = { ...data, path: 'c/1mhddt9byd565w2vg00gk0' };
  // (it is still one after a reload of the page: only what is a connection's address is kept)
  assert.deepEqual(savedFrom([old, savedItem(short)]).map(({ path }) => path), [old.path, short.path]);
  const { ask } = serverOf({ connection: [OK(short), OK(short)], address: [OK({ type: 'connection', from: PLAERRER, to: ERLANGEN, rides: ridesAsked(old.connection), path: short.path })] });
  const known = await askedAnew(old, ask);
  assert.equal(known.path, short.path);
  assert.deepEqual(refreshed([old], old.path, known).map(({ path }) => path), [short.path]);
});

test('a server without an answer says nothing about a kept connection', async () => {
  const [item] = saved(answer([ride('S1', '09:34', '10:51')]));
  const busy = { status: 503, data: null };
  assert.equal(await askedAnew(item, serverOf({ connection: [busy] }).ask), null);
  assert.equal(await askedAnew(item, serverOf({ connection: [{ status: 404, data: null }], address: [busy] }).ask), null);
  await assert.rejects(askedAnew(item, { connection: async () => { throw new TypeError('Failed to fetch'); } }));
});

test('opened with what was last known of it, one says what was wrong with it at once', () => {
  const now = T('09:20');
  const { from, to, connection } = savedItem(answer([ride('S1', '09:34', '10:51')]));
  const head = (more) => html(connectionHead({ from, to, connection, now, ...more }, drawing(now)));
  assert.match(head({ trouble: { what: 'cancelled' } }), /Fahrt fällt aus/);
  assert.match(head({ trouble: { what: 'skipped', stop: 'Erlangen' } }), /Erlangen entfällt/);
  // (the rides, once the server has said them, say it themselves)
  assert.doesNotMatch(head({ trouble: { what: 'cancelled' }, rides: answer([ride('S1', '09:34', '10:51')]).rides }), /Fahrt fällt aus/);
});

// Safari deletes what a page has kept once nobody has used the page for a while, on a home screen or in the Dock it does not
// (#475): the help says so to those it concerns, and to nobody else.
test('Safari on an iPhone, an iPad or a Mac forgets what is kept, other browsers and the page as an app do not', () => {
  const like = (system, rest) => `Mozilla/5.0 (${system}) AppleWebKit/605.1.15 (KHTML, like Gecko) ${rest}`;
  const PHONE = 'iPhone; CPU iPhone OS 18_7 like Mac OS X';
  const MAC = 'Macintosh; Intel Mac OS X 10_15_7';
  const phone = { userAgent: like(PHONE, 'Version/18.6 Mobile/15E148 Safari/604.1'), maxTouchPoints: 5 };
  // (from 26 on an iPhone has "Share" in the menu of Safari, no longer in its bar; its system still says it is 18)
  const menu = { userAgent: like(PHONE, 'Version/26.0 Mobile/15E148 Safari/604.1'), maxTouchPoints: 5 };
  const mac = { userAgent: like(MAC, 'Version/26.0 Safari/605.1.15'), maxTouchPoints: 0 };
  assert.equal(safariForgets(phone, false), 'phone');
  assert.equal(safariForgets(menu, false), 'menu');
  assert.equal(safariForgets({ userAgent: like('iPad; CPU OS 17_6 like Mac OS X', 'Version/17.6 Mobile/15E148 Safari/604.1'), maxTouchPoints: 5 }, false), 'phone');
  assert.equal(safariForgets({ userAgent: like('iPad; CPU OS 18_7 like Mac OS X', 'Version/27.1 Mobile/15E148 Safari/604.1'), maxTouchPoints: 5 }, false), 'phone');
  // (an iPad says it is a Mac, one with a touch screen)
  assert.equal(safariForgets({ ...mac, maxTouchPoints: 5 }, false), 'phone');
  assert.equal(safariForgets(mac, false), 'mac');
  // (a Mac can have a page in its Dock since Safari 17)
  assert.equal(safariForgets({ ...mac, userAgent: like(MAC, 'Version/16.6 Safari/605.1.15') }, false), null);
  for (const kept of [phone, menu, mac]) assert.equal(safariForgets(kept, true), null);
  for (const [system, rest] of [
    [PHONE, 'CriOS/143.0.7499.38 Mobile/15E148 Safari/604.1'],
    [PHONE, 'FxiOS/146.0 Mobile/15E148 Safari/605.1.15'],
    [PHONE, 'Version/18.0 EdgiOS/143.0.3650.80 Mobile/15E148 Safari/605.1.15'],
    [PHONE, 'Version/18.7 Mobile/15E148 DuckDuckGo/7 Safari/605.1.15'],
    [PHONE, 'Mobile/15E148'],
    ['X11; Linux x86_64', 'Version/18.0 Safari/605.1.15'],
    ['Linux; Android 16; Pixel 9; wv', 'Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36'],
    [MAC, 'Chrome/143.0.0.0 Safari/537.36'],
    [MAC, 'Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0'],
  ]) assert.equal(safariForgets({ userAgent: like(system, rest), maxTouchPoints: 5 }, false), null, rest);
});
