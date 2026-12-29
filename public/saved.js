// Planned connections (#476): those a visitor keeps with the bookmark of an
// open connection, to have them again just before they leave. They are kept in
// the browser, as the favourites are, and go nowhere else. One is kept by its
// address, which has its day, its times, its lines and its stops, and by which
// a later timetable is asked for it; with what was last known of it, so that
// the lists have it at once, and also without a connection to the server. It
// goes by itself at the end of its day.
//
// Without the page around it, so that it can be tested as it is
// (test/saved.test.js); app.js keeps, asks and shows them.

import { parseAddress } from './address.js';
import { connectionArrives, connectionLeaves, connectionOver, firstTrouble } from './panel.js';
import { foldedWords } from './stops.js';

// How long before it leaves the header card shows the next one, in s.
export const SOON_S = 3 * 3600;
// How long after it was to arrive one is kept that is under way at midnight: its delay may not have been heard of.
const RIDING_S = 3600;

const TROUBLES = ['cancelled', 'skipped', 'missed'];
const isObject = (value) => value !== null && typeof value === 'object';
const isTime = Number.isFinite;
const isDelay = (value) => value === null || value === undefined || isTime(value);
const isPlace = (place) => isObject(place) && typeof place.name === 'string' && isTime(place.lat) && isTime(place.lon);
const isRide = ({ trip, line, mode, from, until }) => [trip, line, mode].every((text) => typeof text === 'string') && isObject(from) && isObject(until)
  && typeof from.name === 'string' && typeof until.name === 'string' && isTime(from.dep) && isTime(until.arr) && isTime(from.call) && isTime(until.call) && isDelay(from.depDelay) && isDelay(until.arrDelay);
const isLeg = (leg) => isObject(leg) && (leg.kind === 'walk' ? isTime(leg.minutes) : leg.kind === 'ride' && isRide(leg));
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

export const isSaved = (saved, path) => saved.some((item) => item.path === path);

/** Those kept with one more, or without one. */
export const withSaved = (saved, item, yes) => (yes ? [...saved.filter(({ path }) => path !== item.path), item] : saved.filter(({ path }) => path !== item.path));

/** Those kept with what is known now of the one at an address: in its place, and only while it is kept. */
export const refreshed = (saved, path, item) => saved.map((kept) => (kept.path === path ? item : kept));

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
