// Favourites (#245): the stops and lines, and the routes from a stop to
// another (#476), a visitor marks with the heart, so
// that the search has them first. They are kept in the browser, as the
// settings are, and go nowhere else. A favourite is kept by what its address
// says (address.js), its name and its place, not by its id, which changes
// with every timetable: a stop is the one of that name nearest its place, a
// line the one of that name, mode and operator nearest its place, as
// api/address finds them. A stop keeps the kinds that call there as well, for
// its heart on the map where the map has no stations of its own, and the
// lines and directions chosen for it (choice.js, #164), which it opens with. A
// route is kept by its two stops, or without its start where that is wherever
// the visitor is.
// Without the
// page around it, so that it can be tested as it is (test/favourites.test.js);
// app.js and search.js use it.

import { operatorName, parseAddress, slug } from './address.js';

// How far a stop may have moved with a new timetable and still be the one
// marked: as far as api/address looks for a stop of the name.
export const STOP_REACH_M = 1000;
// The same for a line, whose place is the middle of its stations: lines of a
// name in places apart (#152) are towns apart.
export const LINE_REACH_M = 10_000;

export const metres = (lat1, lon1, lat2, lon2) => Math.hypot(lat2 - lat1, (lon2 - lon1) * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180)) * 111_320;

// (to 1e-5 degrees, as the server keeps the places of its stops)
const round5 = (degrees) => Math.round(degrees * 1e5) / 1e5;

const isPlace = (item) => item !== null && typeof item === 'object' && typeof item.name === 'string' && Number.isFinite(item.lat) && Number.isFinite(item.lon);
const isModes = (modes) => Array.isArray(modes) && modes.every((mode) => typeof mode === 'string');
const isLines = (lines) => Array.isArray(lines) && lines.length > 0 && lines.every((key) => typeof key === 'string');
const isRoute = (item) => item !== null && typeof item === 'object' && (item.from === null || isPlace(item.from)) && isPlace(item.to);
const isLine = (item) => isPlace(item) && typeof item.mode === 'string' && typeof item.agency === 'string';

const endOf = ({ name, lat, lon }) => ({ name, lat: round5(lat), lon: round5(lon) });

/**
 * The favourites from what was stored, which may be anything: written by
 * another version of the page or by hand. What is not of their shape is left out.
 * A line's operator is named as the timetable names it now, without a code
 * a feed wrote before its name when the line was kept (#305).
 * @returns {{ stops: {name, lat, lon, modes, lines}[], lines: {name, mode, agency, lat, lon}[], routes: {from, to}[] }},
 *   each end of a route { name, lat, lon }, its start null where that is where the visitor is; `modes` and `lines` of a stop only where they were kept
 */
export function favouritesFrom(stored) {
  const list = (key, shape) => (Array.isArray(stored?.[key]) ? stored[key].filter(shape) : []);
  return {
    stops: list('stops', isPlace).map(({ name, lat, lon, modes, lines }) => ({ name, lat, lon, ...(isModes(modes) ? { modes } : {}), ...(isLines(lines) ? { lines } : {}) })),
    lines: list('lines', isLine).map(({ name, mode, agency, lat, lon }) => ({ name, mode, agency: operatorName(agency), lat, lon })),
    routes: list('routes', isRoute).map(({ from, to }) => ({ from: from && endOf(from), to: endOf(to) })),
  };
}

/** A stop as it is kept, from what api/departures says of it, with the kinds that call there and the lines chosen of it, if any. */
export const stopFavourite = ({ name, lat, lon }, modes, lines = []) => ({ name, lat: round5(lat), lon: round5(lon), modes: [...modes], ...(lines.length ? { lines: [...lines] } : {}) });

/**
 * A line as it is kept, from what api/line says of it: its place is `at`;
 * with the kinds the timetable data gives it where it is shown as another
 * (#358), to know a favourite kept of one of those by. Those are not kept.
 */
export const lineFavourite = ({ name, mode, agency, at: [lat, lon], listed }) => ({ name, mode, agency, lat: round5(lat), lon: round5(lon), ...(listed ? { listed: listed.modes } : {}) });

/** A route as it is kept, from the two stops that connections are between; `mine` where they are from where the visitor is. */
export const routeFavourite = ({ from, to }, mine = false) => ({ from: mine ? null : endOf(from), to: endOf(to) });

/** Whether two stops are the same one, kept in different timetables. */
export const sameStop = (a, b) => a.name === b.name && metres(a.lat, a.lon, b.lat, b.lon) <= STOP_REACH_M;

/**
 * Of stops ({ name, lat, lon }), the one that an address names by its name
 * and place (stopPathAt), as the link of a favourite has it: of that name, the
 * nearest up to STOP_REACH_M away, as api/address finds it. Its index, or -1;
 * -1 also for an address that does not name a stop by its place.
 */
export function stopNamedAt(path, stops) {
  const named = parseAddress(path);
  if (named?.type !== 'stop' || named.lat === undefined) return -1;
  let [found, nearest] = [-1, STOP_REACH_M];
  stops.forEach((stop, i) => {
    if (!isPlace(stop) || slug(stop.name) !== named.name) return;
    const away = metres(named.lat, named.lon, stop.lat, stop.lon);
    // (of the same stop held more than once, the last)
    if (away <= nearest) [found, nearest] = [i, away];
  });
  return found;
}

/**
 * Whether two lines are the same one: also where one is the kind the
 * timetable data gives the other, a bus kept as a tram before the page
 * showed it as a bus (#358).
 */
export const sameLine = (a, b) => a.name === b.name && (a.mode === b.mode || b.listed?.includes(a.mode) || a.listed?.includes(b.mode)) === true && a.agency === b.agency && metres(a.lat, a.lon, b.lat, b.lon) <= LINE_REACH_M;

/** Whether two routes are the same one: between the same stops, that way round, or both from where the visitor is. */
export const sameRoute = (a, b) => (a.from === null || b.from === null ? a.from === b.from : sameStop(a.from, b.from)) && sameStop(a.to, b.to);

const same = (kind) => ({ stops: sameStop, lines: sameLine, routes: sameRoute })[kind];

/** Whether a stop (kind 'stops'), a line ('lines') or a route ('routes') is among the favourites. */
export const isFavourite = (favourites, kind, item) => favourites[kind].some((kept) => same(kind)(kept, item));

/**
 * The favourites with a stop, a line or a route marked or no longer marked. One that
 * is marked goes to the end, as it is now; one that is no longer marked goes
 * with every one kept for it.
 */
export function withFavourite(favourites, kind, item, yes) {
  const others = favourites[kind].filter((kept) => !same(kind)(kept, item));
  // (a line without the kinds the timetable data gives it: they are for knowing it by, not kept, see lineFavourite)
  const kept = { ...item };
  delete kept.listed;
  return { ...favourites, [kind]: yes ? [...others, kept] : others };
}

/** The favourites with the lines chosen of a favourite stop kept, where it is one: in its place in the list. */
export function withChoice(favourites, stop, lines) {
  const stops = favourites.stops.map((kept) => {
    if (!sameStop(kept, stop)) return kept;
    const rest = { ...kept };
    delete rest.lines;
    return lines.length ? { ...rest, lines: [...lines] } : rest;
  });
  return { ...favourites, stops };
}
