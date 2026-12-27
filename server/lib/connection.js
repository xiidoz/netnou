// An open connection (#430). The list has it from a search (#429); once it is
// open, or shared, it is asked for by its rides – each trip with its day, and
// the calls where one gets on and off – and put together from the timetable
// and the live data of now. So it stays the connection it is, whatever a new
// search would find: also where a change no longer works out, or a trip of it
// is cancelled.

import { MAX_RIDES, walkSeconds } from './journeys.js';
import { serviceDayStart } from './time.js';

/**
 * The rides api/connection is asked for (?rides=), one after the other with
 * commas: each the id of its trip with its service day, as api/trip takes
 * it, and the numbers of the calls where one gets on and off (from 0), as
 * <trip>_<yyyymmdd>.<on>.<off>.
 * @returns [{ trip, date, board, alight }], or null for none, more than a
 *   search gives, or what is not written so
 */
export function readRides(text) {
  // (an id of a feed may have any letter in it, a full stop or a comma as well)
  const one = /(.+?)_(\d{8})\.(\d{1,4})\.(\d{1,4})(,|$)/y;
  const rides = [];
  for (let more = true; more;) {
    const found = one.exec(text ?? '');
    if (!found || rides.length === MAX_RIDES) return null;
    rides.push({ trip: found[1], date: found[2], board: Number(found[3]), alight: Number(found[4]) });
    more = found[5] === ',';
  }
  return rides;
}

/**
 * Whether a connection has run (connectionOf): that one would have arrived,
 * and that no ride of it is still to come in, as the first may be where it
 * got so late that the last one was missed long ago.
 * @param now in epoch seconds
 */
export const hasRun = ({ arrival, legs }, now) => arrival < now && legs.every(({ ride }) => !ride || ride.arr < now);

/**
 * When the vehicles of the lines of a connection are on the way one rides,
 * whatever trip they run and in either direction: what a map shows beside its
 * own ones. Off that way a vehicle of the same line has nothing to do with it.
 * @param rides [{ t, board, alight }]: trips by their numbers
 * @param vehicles those under way (Timetable.vehicles)
 * @returns [{ id, from, until }], a vehicle once for each time it is there, in
 *   epoch seconds; without those that have been
 */
export function alongRides(timetable, rides, vehicles) {
  const ways = rides.map(({ t, board, alight }) => ({
    line: timetable.tripLine[t],
    stations: new Set(Array.from(timetable.stopsOf(t).subarray(board, alight + 1), (stop) => timetable.stationOf[stop])),
  }));
  return vehicles.flatMap((v) => ways.flatMap(({ line, stations }) => (v.lineIndex === line ? v.along(stations).map(([from, until]) => ({ id: v.id, from, until })) : [])));
}

/**
 * The connection made of these rides, with the times of now, as the search
 * gives it (connections() in journeys.js).
 * @param rides [{ t, date, board, alight }]: trips by their numbers
 * @param from, to the stations it is from and to, by their numbers
 * @param pace the rider's walking pace in km/h
 * @returns { departure, arrival, changes, legs }, or null where a trip is
 *   unknown or does not run on its day, a call is not one of it, or two
 *   rides, or an end and the ride next to it, are further apart than one walks
 */
export function connectionOf(timetable, realtime, rides, { from, to, pace }) {
  const legs = [];
  let at = from;
  /** The walk from where one is to a station: false where it is too far. */
  const goTo = (station) => {
    if (station === at) return true;
    const metres = timetable.metresBetween(at, station);
    if (metres === null) return false;
    legs.push({ walk: { from: at, to: station, metres, seconds: walkSeconds(metres, pace) } });
    at = station;
    return true;
  };
  let before = null;
  for (const { t, date, board, alight } of rides) {
    if (!(t >= 0) || !timetable.runsOn(t, date) || board < 0 || !(board < alight) || alight >= timetable.stopCount(t)) return null;
    const stops = timetable.stopsOf(t);
    if (!goTo(timetable.stationOf[stops[board]])) return null;
    const base = serviceDayStart(date);
    const day = realtime ? realtime.day(date) : -1;
    const row = day < 0 ? -1 : realtime.row(day, t);
    const depDelay = row < 0 ? null : realtime.depDelay(row, board);
    const arrDelay = row < 0 ? null : realtime.arrDelay(row, alight);
    legs.push({ ride: {
      t, board, alight, rideOn: board === 0 && before !== null && before.date === date && before.alight === timetable.stopCount(before.t) - 1 && timetable.goesOnAs(before.t, t, date),
      date, dep: base + timetable.schedDep(t, board) + (depDelay ?? 0), arr: base + timetable.schedArr(t, alight) + (arrDelay ?? 0), depDelay, arrDelay,
    } });
    at = timetable.stationOf[stops[alight]];
    before = { t, date, alight };
  }
  if (!before || !goTo(to)) return null;
  const first = legs.findIndex(({ ride }) => ride);
  const last = legs.findLastIndex(({ ride }) => ride);
  const onFoot = (walks) => walks.reduce((sum, { walk }) => sum + walk.seconds, 0);
  return {
    departure: legs[first].ride.dep - onFoot(legs.slice(0, first)),
    arrival: legs[last].ride.arr + onFoot(legs.slice(last + 1)),
    changes: legs.filter(({ ride }) => ride && !ride.rideOn).length - 1,
    legs,
  };
}

/**
 * The ways of several connections, for a map that shows them all (#438):
 * those of a list have mostly the same lines, whose ways are the same from
 * one trip to the next, so each is there once.
 * @param connections their rides, as connectionOf() takes them
 * @param asked { from, to, pace } as it takes them
 * @param walkWays WalkWays (walks.js)
 * @returns { ways: [{ mode, path, stops }], before, connections } – the kind of a
 *   ride, its way [lat, lon, …] and the places where one gets on and off; how
 *   the vehicles get to where one gets on (Timetable.wayTo); and for each
 *   connection which of the ways its rides are, the ways of its walks: before
 *   each ride, and after the last, null for none, and which of `before` is
 *   that of each ride, null where its trip begins there. Null for a connection
 *   the timetable does not have.
 */
export function waysOf(timetable, connections, asked, walkWays) {
  const ways = [];
  const before = [];
  const known = new Map(); // a way as text → its index
  const beforeOf = ({ t, board }) => {
    const way = timetable.wayTo(t, board);
    if (!way) return null;
    const key = JSON.stringify(way);
    if (!known.has(key)) known.set(key, before.push(way) - 1);
    return known.get(key);
  };
  const wayOf = ({ t, date, board, alight }) => {
    const { path, stops } = timetable.ride(t, date, board, alight, null);
    const { mode } = timetable.lines[timetable.tripLine[t]];
    const key = `${mode} ${path}`;
    if (!known.has(key)) known.set(key, ways.push({ mode, path, stops: [stops[0], stops.at(-1)].map(({ station, lat, lon }) => ({ station, lat, lon })) }) - 1);
    return known.get(key);
  };
  return {
    connections: connections.map((rides) => {
      const connection = connectionOf(timetable, null, rides, asked);
      if (!connection) return null;
      const walks = Array(rides.length + 1).fill(null);
      let ridden = 0;
      waysOnFoot(timetable, connection.legs, walkWays).forEach((path, k) => {
        if (connection.legs[k].ride) ridden += 1;
        else walks[ridden] = path;
      });
      return { rides: rides.map(wayOf), walks, before: rides.map(beforeOf) };
    }),
    ways,
    before,
  };
}

/**
 * The way of each walk of a connection for the map: from the platform where
 * the ride before it ends to the one where the next one leaves, and at the
 * start and the end of the connection from any platform of the stop, and to
 * any. Where a platform is off the footpaths, from or to any of its stop.
 * @param legs as connectionOf() gives them
 * @param ways WalkWays (walks.js)
 * @returns for each leg [lat, lon, …], or null for a ride and where there is no way on the footpaths
 */
export function waysOnFoot(timetable, legs, ways) {
  const platform = (ride, call) => ride && timetable.stopsOf(ride.t).subarray(ride[call], ride[call] + 1);
  return legs.map(({ walk }, k) => {
    if (!walk) return null;
    const [from, to] = [timetable.platformsOf(walk.from), timetable.platformsOf(walk.to)];
    return ways.way(platform(legs[k - 1]?.ride, 'alight') ?? from, platform(legs[k + 1]?.ride, 'board') ?? to, walk.metres) ?? ways.way(from, to, walk.metres);
  });
}
