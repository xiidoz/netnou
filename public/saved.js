// Planned connections (#476): those a visitor keeps with the bookmark of an
// open connection, to have them again just before they leave. They are kept in
// the browser, as the favourites are, and go nowhere else. One is kept by its
// address, which has its day, its times, its lines and its stops, and by which
// a later timetable is asked for it; with what was last known of it, so that
// the lists have it at once, and also without a connection to the server. It
// goes by itself at the end of its day.
//
// Without the page around it, so that it can be tested as it is
// (test/saved.test.js); app.js keeps, asks and shows them. How they are drawn
// is at the end, with what panel.js has for every connection.

import { parseAddress } from './address.js';
import { commaOf, towards } from './i18n.js';
import { betweenSentences, connectionArrives, connectionByTimetable, connectionLeaves, connectionOver, delayClass, delayText, firstDown, firstTrouble, firstUp, h, hasLeft, iconOf, journeyRow, keepMissed, lineSaid, ridesAsked, troubleSaid, underWay, until, withItsTown, withKinds } from './panel.js';
import { foldedWords } from './stops.js';
import { mdiBookmark } from './vendor/material-design-icons/icons.js';

// How long before it leaves the header card shows the next one, in s.
export const SOON_S = 3 * 3600;
// How long after it was to arrive one is kept that is under way at midnight: its delay may not have been heard of.
const RIDING_S = 3600;

/**
 * Whether the browser forgets by itself what the page keeps in it: Safari
 * deletes it where the page has not been used for 30 days on which Safari was,
 * before version 18 for seven, but not that of a page on the home screen or in
 * the Dock (#475). Another browser puts its own name into what it says of
 * itself, and is not told apart here from one that keeps everything.
 * @param navigator { userAgent, maxTouchPoints }
 * @param app whether the page runs as an app of its own
 * @returns 'menu' on an iPhone that has "Share" in a menu (from version 26 on),
 *   'phone' on an iPhone or an iPad that has it in its bar, 'mac' on a Mac that
 *   can have a page in its Dock, else null
 */
export function safariForgets({ userAgent, maxTouchPoints }, app) {
  const safari = /^Mozilla\/5\.0 \((iPhone|iPad|iPod|Macintosh)\b.* Version\/(\d+)[\d.]*(?: Mobile\/\w+)? Safari\/[\d.]+$/.exec(userAgent);
  if (!safari || app) return null;
  const [, device, version] = safari;
  // (an iPad says it is a Mac)
  if (device === 'iPhone' && Number(version) >= 26) return 'menu';
  if (device !== 'Macintosh' || maxTouchPoints > 1) return 'phone';
  return Number(version) >= 17 ? 'mac' : null;
}

const TROUBLES = ['cancelled', 'skipped', 'missed'];
const isObject = (value) => value !== null && typeof value === 'object';
const isNumber = Number.isFinite;
// (in s: one that no calendar has stops everything that draws it)
const isTime = (value) => isNumber(value) && value > 0 && value < 1e10;
const isDelay = (value) => value === null || value === undefined || (isNumber(value) && Math.abs(value) < 1e6);
const isPlace = (place) => isObject(place) && typeof place.name === 'string' && isNumber(place.lat) && isNumber(place.lon);
const isRide = ({ trip, line, mode, from, until }) => [trip, line, mode].every((text) => typeof text === 'string') && isObject(from) && isObject(until)
  && typeof from.name === 'string' && typeof until.name === 'string' && isTime(from.dep) && isTime(until.arr) && isNumber(from.call) && isNumber(until.call) && isDelay(from.depDelay) && isDelay(until.arrDelay);
const isLeg = (leg) => isObject(leg) && (leg.kind === 'walk' ? isDelay(leg.minutes ?? NaN) : leg.kind === 'ride' && isRide(leg));
const isConnection = (connection) => isObject(connection) && Array.isArray(connection.legs) && connection.legs.every(isLeg) && connection.legs.some(({ kind }) => kind === 'ride');
const isItem = (item) => isObject(item) && typeof item.path === 'string' && parseAddress(item.path)?.type === 'connection' && isPlace(item.from) && isPlace(item.to) && isConnection(item.connection) && isTime(item.now);

const placeKept = ({ name, town, lat, lon }) => ({ name, ...(typeof town === 'string' ? { town } : {}), lat, lon });
const connectionKept = ({ departure, arrival, changes, legs }) => ({ departure, arrival, changes, legs });

/**
 * The planned connections from what was stored, which may be anything:
 * written by another version of the page, by another tab or by hand. What is
 * not of their shape is left out, and so is one that is there twice.
 * @returns [{ path, from, to, connection, now, realtimeAt, trouble, troubleAt, gone }]: its address; its two ends, each { name, town,
 *   lat, lon }; the connection as api/journeys has it, as it was known at `now`, and from when the realtime data was; what is
 *   wrong with it, 'cancelled', 'skipped' (at the stop `troubleAt`) or 'missed' (firstTrouble in panel.js), or null; and `gone`
 *   where the timetable did not have it any more
 */
export function savedFrom(stored) {
  const items = (Array.isArray(stored) ? stored.filter(isItem) : []).map(({ path, from, to, connection, now, realtimeAt, trouble, troubleAt, gone }) => ({
    path, from: placeKept(from), to: placeKept(to), connection: connectionKept(connection), now, realtimeAt: isTime(realtimeAt) ? realtimeAt : null,
    trouble: TROUBLES.includes(trouble) ? trouble : null, ...(typeof troubleAt === 'string' ? { troubleAt } : {}), ...(gone === true ? { gone } : {}),
  }));
  return items.filter(({ path }, k) => items.findIndex((item) => item.path === path) === k);
}

/** A connection as it is kept, from what is known of it: an answer of api/connection, or the same without its `rides` as a list has it. */
export function savedItem(data) {
  const { path, from, to, connection, now, realtimeAt = null } = data;
  // (the way of a walk on the map is long, and comes again with the next answer)
  const legs = connection.legs.map((leg) => (leg.kind === 'walk' ? Object.fromEntries(Object.entries(leg).filter(([key]) => key !== 'path')) : leg));
  const wrong = firstTrouble(data);
  return { path, from: placeKept(from), to: placeKept(to), connection: connectionKept({ ...connection, legs }), now, realtimeAt, trouble: wrong?.what ?? null, ...(wrong?.stop ? { troubleAt: wrong.stop } : {}) };
}

// (umlauts as they are typed on a keyboard without them, as the search takes them: "nuernberg")
const inTwoLetters = (name) => name.toLowerCase().replace(/[äöü]/g, (letter) => `${{ ä: 'a', ö: 'o', ü: 'u' }[letter]}e`);

/** Whether what is typed finds what is kept, by the names of its stops: each word typed begins a word of one of them. */
export function namesMatch(typed, names) {
  const words = foldedWords(typed);
  const known = names.flatMap((name) => [...foldedWords(name), ...foldedWords(inTwoLetters(name))]);
  return words.length > 0 && words.every((word) => known.some((one) => one.startsWith(word)));
}

/** Those that what is typed finds, by the names and the towns of the stops they go from and to, in the order they leave. */
export const foundIn = (saved, typed) => inOrder(saved).filter(({ from, to }) => namesMatch(typed, [from.name, from.town, to.name, to.town].filter(Boolean)));

export const isSaved = (saved, path) => saved.some((item) => item.path === path);

/** Those kept with one more, or without one. */
export const withSaved = (saved, item, yes) => (yes ? [...saved.filter(({ path }) => path !== item.path), item] : saved.filter(({ path }) => path !== item.path));

/** Those kept with what is known now of the one at an address: in its place, and only while it is kept; once, where another one kept has come to be the same. */
export const refreshed = (saved, path, item) => (isSaved(saved, path) ? saved.filter((kept) => kept.path === path || kept.path !== item.path).map((kept) => (kept.path === path ? item : kept)) : saved);

/** In the order they leave, as late as they are. */
export const inOrder = (saved) => [...saved].sort((a, b) => connectionLeaves(a.connection) - connectionLeaves(b.connection) || (a.path < b.path ? -1 : 1));

/**
 * Those still to be kept: each until the end of the day it leaves on, and one
 * that is under way then until it has arrived.
 * @param day (epoch seconds) => the day it is then where the area is, YYYY-MM-DD
 */
export const keptOn = (saved, now, day) => saved.filter(({ connection }) => day(connectionLeaves(connection)) >= day(now) || connectionArrives(connection) + RIDING_S >= now);

/**
 * How one stands: 'gone' where the timetable has it no more, 'cancelled'
 * where a trip of it is, which it stays (it has not left), 'over' once it has
 * arrived, 'skipped' and 'missed' where a stop or a change of it does not
 * work, else null.
 */
export function stateOf({ connection, trouble, gone }, now) {
  if (gone) return 'gone';
  if (trouble === 'cancelled') return trouble;
  return connectionOver(connection, now) ? 'over' : trouble;
}

const runs = (item) => !item.gone && item.trouble !== 'cancelled';
const sameEnd = (a, b) => a.name === b.name && a.town === b.town;

/**
 * The next one: the first that is not over; one that does not run, as it is
 * cancelled or not in the timetable any more, only until it was to leave, and
 * not where another one kept for the same way within the next hours runs (the
 * rider takes that one). Null where there is none.
 */
export function nextSaved(saved, now) {
  const ahead = inOrder(saved).filter((item) => (runs(item) ? stateOf(item, now) !== 'over' : connectionLeaves(item.connection) >= now));
  const [first = null] = ahead;
  if (!first || runs(first)) return first;
  const instead = ahead.find((item) => runs(item) && sameEnd(item.from, first.from) && sameEnd(item.to, first.to) && connectionLeaves(item.connection) - connectionLeaves(first.connection) <= SOON_S);
  return instead ?? first;
}

/** The one the header card shows: the next one, from SOON_S before it leaves until it arrives. */
export function onCard(saved, now) {
  const next = nextSaved(saved, now);
  return next && connectionLeaves(next.connection) - now <= SOON_S ? next : null;
}

/**
 * What the server says now of one that is kept. It is asked for by its rides,
 * as an open connection is; where these are not there any more, or are those
 * of another by now, as a new timetable gives the ids of its trips anew, its
 * address is looked up, which finds it by its lines and its times, or leads
 * to the connections around it: then the timetable does not have it, unless
 * it has left, which its time says.
 * @param ask { connection(rides, from, to), address(path) }: api/connection and api/address, each answering { status, data }; they
 *   fail where there is no connection to the server, and so does this
 * @returns it as it is to be kept from now on, or null where there is no word of it
 */
export async function askedAnew(item, ask) {
  const { path, from, to, connection } = item;
  const renewed = (data) => savedItem({ ...data, connection: keepMissed(data.connection, connection) });
  if (!item.gone) {
    const { status, data } = await ask.connection(ridesAsked(connection), from, to);
    if (data?.path === path) return renewed(data);
    if (!data && status !== 404) return null;
  }
  const { status, data: found } = await ask.address(path);
  if (found?.type === 'connection') {
    const { data } = await ask.connection(found.rides, found.from, found.to);
    return data ? renewed(data) : null;
  }
  return status === 404 || (found && !found.ran) ? { ...item, gone: true } : null;
}

// ---------- how they are drawn ----------

/** How one stands in the list and in what is typed for: as it does (stateOf), and 'left' as well once its first ride has, while it is on its way. */
const stateListed = (item, now) => stateOf(item, now) ?? (underWay(item.connection, now) ? 'left' : null);

/** How one stands, in the words of the page; null where there is nothing to say. */
function standsSaid(item, state, { t }) {
  if (state === 'gone') return t('saved.gone');
  if (state === 'over' || state === 'left') return t('saved.left');
  return troubleSaid(state && { what: state, stop: item.troubleAt }, { t });
}

/** Whether the time it leaves is behind it, or it does not run: nothing says then in how many minutes it leaves. */
const isQuiet = ({ connection }, state, now) => ['gone', 'over', 'cancelled'].includes(state) || hasLeft(connectionLeaves(connection), now);

/** Whether a delay of it that is not known is to be expected: the "?" of the map (delayFlag). Not without realtime data, nor long before it leaves. */
const isLive = ({ connection, realtimeAt }, state, now) => realtimeAt !== null && state !== 'gone' && state !== 'over' && !connectionByTimetable(connection, now);

/** Whether what is known of its delays is a while old: they are drawn grey then, as of details whose connection is lost. */
const isOld = (item, { now, staleS }) => now - item.now > staleS;

/** The day of a time, as it begins a line: "Heute", "Morgen", "Fr., 8. Jan.". */
const dayOfIt = (at, { t, lang, now, dayNear }) => firstUp(dayNear(at, now) ?? t('facts.todayMark'), lang);

/**
 * The list of them, by day, each as connections have a row everywhere
 * (journeyRow), with where it goes from and to above it, as the list has them
 * for several ways, and below it how it stands. One that has left or is not
 * in the timetable any more is quiet; the latter opens the connections around
 * its time, where it has no bookmark to take it back with, so that is beside
 * its row.
 * @param context as details are drawn with, and `staleS`: after how long delays are old, in s
 */
export function savedLists(saved, context) {
  const { t, lang, now } = context;
  const drawn = withKinds(saved.map(({ connection }) => connection), context);
  const rowOf = (item) => {
    const { path, from, to, connection } = item;
    const state = stateListed(item, now);
    const past = ['gone', 'over', 'left'].includes(state);
    const kept = {
      path, route: towards(withItsTown(to, context), withItsTown(from, context)),
      routeSaid: [firstUp(t('board.from', { stop: withItsTown(from, context) }), lang), firstDown(t('journeys.to', { stop: withItsTown(to, context) }), lang)].join(commaOf(lang)),
      note: standsSaid(item, state, context), wrong: !past, quiet: isQuiet(item, state, now),
    };
    const label = t('saved.remove');
    return h('li', { class: past ? 'past' : isOld(item, context) ? 'stale' : null }, journeyRow(connection, { ...drawn, live: isLive(item, state, now) }, { kept }),
      state === 'gone' ? h('button', { type: 'button', class: 'unsave', 'data-unsave': path, 'data-focus': `unsave ${path}`, 'aria-label': label, title: label }, iconOf(mdiBookmark)) : null);
  };
  const days = [];
  for (const item of inOrder(saved)) {
    const name = dayOfIt(connectionLeaves(item.connection), context);
    if (days.at(-1)?.name !== name) days.push({ name, rows: [] });
    days.at(-1).rows.push(rowOf(item));
  }
  return days.flatMap(({ name, rows }) => [h('h2', { class: 'rows-head day-head' }, name), h('ul', { class: 'rows journeys saved' }, rows)]);
}

/** A time as planned with its delay after it, "09:34 +3"; without one that is on time, and with the "?" where none is reported but could be. */
function withDelay(at, delay, live, context) {
  const { time } = context;
  const late = Math.round((delay ?? 0) / 60) * 60;
  const text = late ? delayText(delay) : live && (delay === null || delay === undefined) ? '?' : null;
  return { day: dayOfIt(at - late, context), planned: time(at - late), shown: [time(at - late), text ? [' ', h('span', { class: 'delay', 'data-delay': late ? delayClass(delay) : 'none' }, text)] : null] };
}

/** The first and the last ride of a connection, whose delays are those of when it leaves and arrives. */
const endsOf = ({ legs }) => [legs.find(({ kind }) => kind === 'ride'), legs.findLast(({ kind }) => kind === 'ride')];

/** That its first ride is late or early, spoken; null where it is on time or not known. */
function lateSaid({ connection }, { t, lang, ...context }) {
  const [{ line, mode, from }] = endsOf(connection);
  const minutes = Math.round((from.depDelay ?? 0) / 60);
  const named = lineSaid(line, mode, { t, lang, ...context });
  return minutes > 0 ? t('journeys.lateSaid', { line: named, count: minutes }) : minutes < 0 ? t('journeys.earlySaid', { line: named, count: -minutes }) : null;
}

/** When the next one leaves and where it goes, spoken: "Heute 09:34 nach Erlangen", with its delay and how it stands. */
function nextSaid(item, state, context) {
  const { t, lang, now } = context;
  const { day, planned } = withDelay(connectionLeaves(item.connection), endsOf(item.connection)[0].from.depDelay, false, context);
  return [t('saved.next', { when: `${day} ${planned}`, stop: withItsTown(item.to, context) }), standsSaid(item, state, context), lateSaid(item, context),
    isQuiet(item, state, now) ? null : until(item.connection, context).said].filter(Boolean).map((part) => firstUp(part, lang));
}

/**
 * The next one on the header card (onCard): when it leaves and arrives, as
 * planned with the delays, where it goes, what is wrong with it before that,
 * and on the right in how many minutes it leaves, or one sets off, as in every
 * list of connections.
 */
export function savedNext(item, context) {
  const { t, now, lang } = context;
  const { path, to, connection } = item;
  const state = stateOf(item, now);
  const live = isLive(item, state, now);
  const [first, last] = endsOf(connection);
  const [leaves, arrives] = [withDelay(connectionLeaves(connection), first.from.depDelay, live, context), withDelay(connectionArrives(connection), last.until.arrDelay, false, context)];
  const [wrong, when] = [standsSaid(item, state, context), isQuiet(item, state, now) ? null : until(connection, context)];
  const parts = betweenSentences(context);
  return h('button', { type: 'button', class: isOld(item, context) ? 'saved-next stale' : 'saved-next', 'data-saved': path },
    iconOf(mdiBookmark),
    h('span', { class: 'what', 'aria-hidden': 'true' },
      h('span', { class: 'when' }, leaves.shown, ' – ', arrives.shown),
      h('span', { class: 'to' }, wrong ? [h('span', { class: 'alert' }, wrong), ' · '] : null, t('journeys.to', { stop: withItsTown(to, context) }))),
    when?.shown.length ? h('span', { class: when.kind ? `minutes ${when.kind}` : 'minutes', 'aria-hidden': 'true' }, when.shown) : null,
    h('span', { class: 'spoken' }, [t('saved.title'), ...nextSaid(item, state, context)].map((part) => firstUp(part, lang)).join(parts) + parts.trim()));
}

/** What the row at the top of the search says: that it has the connections kept, and below it the next of them, with its day, its delay, and what is wrong with it. */
export function savedLine(saved, context) {
  const { t, now } = context;
  const next = nextSaved(saved, now);
  return h('span', { class: 'name' }, h('span', { class: 'stop' }, t('saved.title')),
    next ? leavesOn(next, stateOf(next, now), context, (when) => t('saved.next', { when, stop: withItsTown(next.to, context) })) : null);
}

/** When one leaves, as the small print of a row says it, with its day, its delay and what is wrong with it before that: `around(when)` puts words around it. */
function leavesOn(item, state, context, around = (when) => when) {
  const { day, shown } = withDelay(connectionLeaves(item.connection), endsOf(item.connection)[0].from.depDelay, isLive(item, state, context.now), context);
  const wrong = standsSaid(item, state, context);
  const [before, after = ''] = around('\ue000').split('\ue000');
  return h('span', { class: isOld(item, context) ? 'town stale' : 'town' }, wrong ? [h('span', { class: ['gone', 'over', 'left'].includes(state) ? null : 'alert' }, wrong), ' · '] : null, before, day, ' ', shown, after);
}

/** What the row of one says that was typed for: from where to where it goes, and below it when. */
export const savedFound = (item, context) => h('span', { class: 'name' },
  h('span', { class: 'stop' }, towards(withItsTown(item.to, context), withItsTown(item.from, context))), leavesOn(item, stateListed(item, context.now), context));
