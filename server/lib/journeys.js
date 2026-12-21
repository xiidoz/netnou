// The search for connections between two stations (#429): RAPTOR (Delling,
// Pajor and Werneck, 2012), which goes round by round, one ride more in each,
// over routes whose trips keep their order at every stop.
//
// The dataset is nearly in that shape already: a station knows the stop
// sequences (patterns) that call at it, and a pattern its trips. What the
// search needs besides is laid over a Schedule here, once for a timetable, in
// arrays of its own:
//   - routes: the trips of a pattern, split where a trip overtakes an earlier
//     one, so that within a route the first to leave a stop is the first to
//     get anywhere after it;
//   - stations: every station a trip calls at, numbered from 0 for the arrays
//     of the search;
//   - walks: the stations whose nearest platforms are within WALK_M of each
//     other, with the metres between those platforms. The feed has no
//     footpaths: how long a walk takes is estimated from the metres and the
//     rider's pace (walkSeconds).
// It is meant to run in a thread of its own (journeys-worker.js), which lays
// a Schedule over the bytes of the dataset the server already has.

import { addDays, localDate, serviceDayStart } from './time.js';

/** How far apart the nearest platforms of two stations may be for a walk between them, in metres. */
export const WALK_M = 1000;
/** How many connections one answer holds. */
export const COUNT = 5;
/** The most rides a connection may have. */
export const MAX_RIDES = 8;
/** How much earlier a connection with one change more has to arrive to be offered as well, in seconds. */
export const MORE_CHANGES_S = 600;
/** How far ahead of the time asked for connections may leave, in seconds. */
export const HORIZON_S = 86_400;

/** The walking paces a rider can set, in km/h, and the one where none is set (#430). */
export const PACES = [3, 4, 5, 6, 7];
export const PACE = 5;

/** The pace a rider asks for (?pace=): one of PACES, the usual one where it is another or none. */
export function paceOf(text) {
  const pace = text === null || text === '' ? NaN : Number(text);
  return PACES.includes(pace) ? pace : PACE;
}

/** Squares of the grid the walks are found in, in degrees: some 1.1 km north to south. */
const CELL = 0.01;

/**
 * How long a walk takes, in seconds: the straight line between the platforms
 * made 30 % longer for the way around buildings and across streets, at the
 * pace in km/h, in whole minutes, rounded up. A pace that is not offered
 * counts as the usual one.
 */
export function walkSeconds(metres, pace) {
  const kmh = PACES.includes(pace) ? pace : PACE;
  // (metres × 1.3 / (km/h ÷ 3.6) seconds is metres × 39 / (500 × km/h) minutes:
  // in whole numbers, so that 26 minutes do not come out as 26.0000001)
  return Math.ceil((Math.round(metres) * 39) / (500 * kmh)) * 60;
}

/** Later than any time of a search, which counts in seconds from the time asked for. */
const INF = 0x3fffffff;
/** How many service days the trips of each route are kept for at once (dayIndex). */
const DAYS_KEPT = 4;

const metresApart = (lat1, lon1, lat2, lon2) => Math.hypot((lon2 - lon1) * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180), lat2 - lat1) * 111_320;
const cellKey = (row, col) => (row + 10_000) * 40_000 + col + 20_000;

/** When a journey leaves: its first ride, less the walk to it. */
function departureOf(legs) {
  let before = 0;
  for (const { ride, walk } of legs) {
    if (ride) return ride.dep - before;
    before += walk.seconds;
  }
  return null;
}

/** What tells one connection from another: its rides and walks. */
function legsKey(legs) {
  return legs.map(({ ride, walk }) => (ride ? `${ride.t}_${ride.date} ${ride.board}-${ride.alight}` : `${walk.from}-${walk.to}`)).join(',');
}

export class Journeys {
  /** @param schedule a Schedule (timetable.js), or a Timetable */
  constructor(schedule) {
    this.schedule = schedule;
    const { patternStart, patternStops, stationOf, tripPattern, tripStart, tripProfile, profileStart, profileTimes } = schedule;
    const patternCount = patternStart.length - 1;
    const tripCount = tripPattern.length;
    const stopCount = stationOf.length;

    // Stations: those a pattern calls at, numbered in the order they are met.
    this.cid = new Int32Array(stopCount).fill(-1);
    const stations = [];
    for (let k = 0; k < patternStops.length; k++) {
      const station = stationOf[patternStops[k]];
      if (this.cid[station] < 0) {
        this.cid[station] = stations.length;
        stations.push(station);
      }
    }
    this.station = Int32Array.from(stations);
    this.stationCount = stations.length;

    // The trips of each pattern in the order of their first departures.
    const first = new Int32Array(patternCount + 1);
    for (let t = 0; t < tripCount; t++) first[tripPattern[t] + 1]++;
    for (let p = 0; p < patternCount; p++) first[p + 1] += first[p];
    const ofPattern = new Int32Array(tripCount);
    {
      const next = first.slice(0, patternCount);
      for (let t = 0; t < tripCount; t++) ofPattern[next[tripPattern[t]]++] = t;
      for (let p = 0; p < patternCount; p++) ofPattern.subarray(first[p], first[p + 1]).sort((a, b) => tripStart[a] - tripStart[b] || a - b);
    }

    // Routes. A trip joins the first route of its pattern none of whose trips
    // it overtakes: leaving no stop and getting to none before the trip
    // ahead of it does. Trips of one set of running times never overtake.
    const keepsBehind = (ahead, behind, n) => {
      if (tripProfile[ahead] === tripProfile[behind]) return true;
      const a = profileStart[tripProfile[ahead]];
      const b = profileStart[tripProfile[behind]];
      const later = tripStart[behind] - tripStart[ahead];
      for (let k = 0; k < 2 * n; k++) if (later + profileTimes[b + k] < profileTimes[a + k]) return false;
      return true;
    };
    this.patternRouteStart = new Int32Array(patternCount + 1);
    const routePattern = [];
    const routeTripStart = [];
    this.routeTrips = new Int32Array(tripCount);
    this.routeOfTrip = new Int32Array(tripCount).fill(-1);
    let filled = 0;
    for (let p = 0; p < patternCount; p++) {
      this.patternRouteStart[p] = routePattern.length;
      const n = patternStart[p + 1] - patternStart[p];
      const routes = [];
      for (let k = first[p]; k < first[p + 1]; k++) {
        const t = ofPattern[k];
        const route = routes.find((trips) => keepsBehind(trips[trips.length - 1], t, n));
        if (route) route.push(t);
        else routes.push([t]);
      }
      for (const trips of routes) {
        const r = routePattern.length;
        routePattern.push(p);
        routeTripStart.push(filled);
        for (const t of trips) {
          this.routeTrips[filled++] = t;
          this.routeOfTrip[t] = r;
        }
      }
    }
    this.patternRouteStart[patternCount] = routePattern.length;
    routeTripStart.push(filled);
    this.routePattern = Int32Array.from(routePattern);
    this.routeTripStart = Int32Array.from(routeTripStart);
    this.routeCount = routePattern.length;

    // Each station's visits: the patterns that call at it and where.
    const visits = new Int32Array(this.stationCount + 1);
    for (let k = 0; k < patternStops.length; k++) visits[this.cid[stationOf[patternStops[k]]] + 1]++;
    for (let c = 0; c < this.stationCount; c++) visits[c + 1] += visits[c];
    this.visitStart = visits;
    this.visitPattern = new Int32Array(patternStops.length);
    this.visitPosition = new Int32Array(patternStops.length);
    {
      const next = visits.slice(0, this.stationCount);
      for (let p = 0; p < patternCount; p++) {
        for (let k = patternStart[p]; k < patternStart[p + 1]; k++) {
          const c = this.cid[stationOf[patternStops[k]]];
          this.visitPattern[next[c]] = p;
          this.visitPosition[next[c]++] = k - patternStart[p];
        }
      }
    }
    this.#findWalks();

    // The trips of each block_id in the order they leave: one vehicle runs
    // them in a row, and a rider stays on from one to the next.
    this.blockTrips = new Map();
    const block = schedule.tripBlock;
    for (let t = 0; block && t < tripCount; t++) {
      if (block[t] < 0) continue;
      if (!this.blockTrips.has(block[t])) this.blockTrips.set(block[t], []);
      this.blockTrips.get(block[t]).push(t);
    }
    for (const trips of this.blockTrips.values()) trips.sort((a, b) => tripStart[a] - tripStart[b] || a - b);
    this.days = new Map();
    this.live = { realtime: null, late: new Int32Array(this.routeCount), early: new Int32Array(this.routeCount) };
    this.noDelays = this.live;
  }

  /**
   * The trips of every route that run on a service day, in the order of the
   * route: those of route r from start[r] to start[r + 1] - 1 of trips. Made
   * when a day is first asked for and kept for a few days.
   */
  dayIndex(date) {
    let index = this.days.get(date);
    if (index) return index;
    const d = this.schedule.dateIndex.get(date);
    if (d === undefined) return null;
    const active = this.schedule.serviceOnDate[d];
    const { tripService } = this.schedule;
    const start = new Int32Array(this.routeCount + 1);
    let n = 0;
    for (let k = 0; k < this.routeTrips.length; k++) if (active[tripService[this.routeTrips[k]]]) n++;
    const trips = new Int32Array(n);
    n = 0;
    for (let r = 0; r < this.routeCount; r++) {
      start[r] = n;
      for (let k = this.routeTripStart[r]; k < this.routeTripStart[r + 1]; k++) {
        const t = this.routeTrips[k];
        if (active[tripService[t]]) trips[n++] = t;
      }
    }
    start[this.routeCount] = n;
    index = { start, trips };
    if (this.days.size >= DAYS_KEPT) this.days.delete(this.days.keys().next().value);
    this.days.set(date, index);
    return index;
  }

  /**
   * How much later and how much earlier than planned the trips of each route
   * run at most, by the live data: how far around a time the trips that may
   * leave then are looked for (search).
   */
  #liveBounds(realtime) {
    if (!realtime) return this.noDelays;
    if (this.live.realtime === realtime) return this.live;
    const late = new Int32Array(this.routeCount);
    const early = new Int32Array(this.routeCount);
    const { at, arr, dep } = realtime.columns;
    for (let row = 0; row < realtime.trip.length; row++) {
      const r = this.routeOfTrip[realtime.trip[row]];
      for (let k = at[row]; k < at[row + 1]; k++) {
        for (const delay of [arr[k], dep[k]]) {
          // (NONE, nothing known, is far below any delay)
          if (delay <= -21_600) continue;
          if (delay > late[r]) late[r] = delay;
          if (-delay > early[r]) early[r] = -delay;
        }
      }
    }
    this.live = { realtime, late, early };
    return this.live;
  }

  /** The trip the vehicle of trip t runs next on service day `date` (by its block_id), or -1. */
  #nextInBlock(t, date) {
    const block = this.schedule.tripBlock?.[t] ?? -1;
    if (block < 0) return -1;
    const trips = this.blockTrips.get(block);
    for (let k = trips.indexOf(t) + 1; k < trips.length; k++) if (this.schedule.runsOn(trips[k], date)) return trips[k];
    return -1;
  }

  /** The arrays of a search, made once: for each round and station the earliest arrival and how it was got to. */
  #buffers() {
    if (this.buffers) return this.buffers;
    const n = this.stationCount;
    const rounds = () => Array.from({ length: MAX_RIDES + 1 }, () => new Int32Array(n));
    this.buffers = {
      // by a vehicle, and on foot; for the latter where from (-1: the start)
      veh: rounds(), walk: rounds(), walkFrom: rounds(),
      // the trip, which of the days searched, where it was got on and where off
      trip: rounds(), day: Array.from({ length: MAX_RIDES + 1 }, () => new Int8Array(n)),
      board: Array.from({ length: MAX_RIDES + 1 }, () => new Int16Array(n)), alight: Array.from({ length: MAX_RIDES + 1 }, () => new Int16Array(n)),
      marked: new Uint8Array(n), markList: new Int32Array(n), prevList: new Int32Array(n), boardable: new Uint8Array(n),
      reached: new Uint8Array(n), reachedList: new Int32Array(n),
      queue: new Int32Array(this.routeCount).fill(-1), queueList: new Int32Array(this.routeCount), runs: new Uint8Array(this.routeCount),
    };
    return this.buffers;
  }

  /**
   * The earliest arrivals at a station by number of rides: for each number of
   * rides the journey that gets there earliest, where it is earlier than any
   * with fewer. Live data counts: delays at each stop, cancelled trips, stops
   * a trip passes.
   * @param from, to stations (stop indexes)
   * @param since leaving no earlier, epoch seconds
   * @param change the rider's minutes to change, in seconds
   * @param pace the rider's walking pace in km/h (walkSeconds)
   * @param realtime a Snapshot (snapshot.js) or null
   * @returns [{ rides, departure, arrival, legs }]: departure and arrival in
   *   epoch seconds; legs { ride: { t, date, board, alight, dep, arr, rideOn,
   *   depDelay, arrDelay } } or { walk: { from, to, metres, seconds } }, from
   *   and to stations; dep and arr as expected, the delays in them apart (null
   *   where none is reported: the answer tells that from on time)
   */
  search({ from, to, since, change, pace, realtime = null }) {
    const s = this.schedule;
    const origin = this.cid[s.stationOf[from]];
    const target = this.cid[s.stationOf[to]];
    if (origin === undefined || target === undefined || origin < 0 || target < 0 || origin === target) return [];
    const b = this.#buffers();
    const { veh, walk, walkFrom, trip: viaTrip, day: viaDay, board: viaBoard, alight: viaAlight, marked, boardable, reached, reachedList, queue, queueList, runs } = b;
    let { markList, prevList } = b;
    const { late, early } = this.#liveBounds(realtime);
    const { patternStart, patternStops, stationOf, tripStart, tripProfile, profileStart, profileTimes } = s;
    const { routePattern, patternRouteStart, visitStart, visitPattern, visitPosition, walkStart, walkTo, walkMetres, cid } = this;
    const plannedArr = (t, p) => tripStart[t] + profileTimes[profileStart[tripProfile[t]] + 2 * p];
    const plannedDep = (t, p) => tripStart[t] + profileTimes[profileStart[tripProfile[t]] + 2 * p + 1];

    // The service days whose trips may run then: from the day before the
    // one of `since` (trips after midnight) to two days after. Times count
    // in seconds from `since`.
    const first = localDate(since);
    const days = [];
    for (let off = -1; off <= 2; off++) {
      const date = addDays(first, off);
      const index = this.dayIndex(date);
      if (index) days.push({ date, base: serviceDayStart(date) - since, index, live: realtime ? realtime.day(date) : -1 });
    }
    runs.fill(0);
    for (const { index } of days) for (let r = 0; r < this.routeCount; r++) if (index.start[r + 1] > index.start[r]) runs[r] = 1;
    const rowOf = (dayAt, t) => (dayAt.live < 0 ? -1 : realtime.row(dayAt.live, t));
    const arrOf = (dayAt, t, row, p) => dayAt.base + plannedArr(t, p) + (row < 0 ? 0 : realtime.arrDelay(row, p) ?? 0);
    const depOf = (dayAt, t, row, p) => dayAt.base + plannedDep(t, p) + (row < 0 ? 0 : realtime.depDelay(row, p) ?? 0);
    const passes = (row, p) => row >= 0 && realtime.skipped(row, p);
    const cancelled = (row) => realtime.cancelled[row] === 1;
    // The trip of route r that leaves position p first once the rider is
    // ready there, on any of the days, earlier than `before`, and calls at
    // position `serves` as well where that is given: looked for from the
    // planned departure that might, late as trips of the route run, leave
    // then, until one planned so much later that, early as they run, it
    // cannot leave sooner. Sets found (trip, day, row) and returns its
    // departure, or `before` where there is none.
    const found = { t: -1, day: 0, row: -1 };
    const firstLeaving = (r, p, ready, before, serves = -1) => {
      found.t = -1;
      let best = before;
      for (let d = 0; d < days.length; d++) {
        const { index, base: dayBase } = days[d];
        const list = index.trips;
        let low = index.start[r];
        let high = index.start[r + 1];
        const end = high;
        const want = ready - dayBase - late[r];
        while (low < high) {
          const middle = (low + high) >> 1;
          if (plannedDep(list[middle], p) < want) low = middle + 1;
          else high = middle;
        }
        for (let i = low; i < end; i++) {
          const other = list[i];
          if (dayBase + plannedDep(other, p) - early[r] >= best) break;
          const row = rowOf(days[d], other);
          if (row >= 0 && (cancelled(row) || passes(row, p) || (serves >= 0 && passes(row, serves)))) continue;
          const leaves = depOf(days[d], other, row, p);
          if (leaves >= ready && leaves < best) {
            best = leaves;
            found.t = other;
            found.day = d;
            found.row = row;
          }
        }
      }
      return best;
    };

    for (let k = 0; k <= MAX_RIDES; k++) {
      veh[k].fill(INF);
      walk[k].fill(INF);
    }
    let marks = 0;
    const mark = (c) => {
      if (!marked[c]) {
        marked[c] = 1;
        markList[marks++] = c;
      }
    };
    // Round 0: the start, and the stations a walk away. (Not the walk to the
    // destination alone: that is no connection, and the rides are offered
    // whether or not they are quicker, see connections.)
    walk[0][origin] = 0;
    walkFrom[0][origin] = -1;
    mark(origin);
    for (let w = walkStart[origin]; w < walkStart[origin + 1]; w++) {
      const o = walkTo[w];
      if (o === target) continue;
      walk[0][o] = walkSeconds(walkMetres[w], pace);
      walkFrom[0][o] = origin;
      mark(o);
    }

    let bound = INF; // the earliest arrival at the destination so far
    const rideOns = new Map(); // round * stations + station → the ride a vehicle went on from: { t, board, day }
    const results = [];
    for (let k = 1; k <= MAX_RIDES && marks; k++) {
      veh[k].set(veh[k - 1]);
      walk[k].set(walk[k - 1]);
      const vk = veh[k];
      const wk = walk[k];
      const vp = veh[k - 1];
      const wp = walk[k - 1];
      // (how soon one can get on at a station reached in the round before: after the minutes to change, but at the start at once)
      const readyAt = (c) => Math.min(vp[c] === INF ? INF : vp[c] + change, wp[c] === INF ? INF : wp[c] + (k === 1 ? 0 : change));
      { const swap = prevList; prevList = markList; markList = swap; }
      const previous = marks;
      marks = 0;
      let queued = 0;
      for (let m = 0; m < previous; m++) {
        const c = prevList[m];
        marked[c] = 0;
        boardable[c] = 1;
        for (let v = visitStart[c]; v < visitStart[c + 1]; v++) {
          const pattern = visitPattern[v];
          const position = visitPosition[v];
          if (position === patternStart[pattern + 1] - patternStart[pattern] - 1) continue;
          for (let r = patternRouteStart[pattern]; r < patternRouteStart[pattern + 1]; r++) {
            if (!runs[r]) continue;
            if (queue[r] < 0) {
              queue[r] = position;
              queueList[queued++] = r;
            } else if (position < queue[r]) queue[r] = position;
          }
        }
      }
      let reachedCount = 0;
      const arrive = (c, a, t, dayAt, boardAt, alightAt) => {
        if (a >= vk[c] || a >= bound) return false;
        vk[c] = a;
        rideOns.delete(k * this.stationCount + c);
        viaTrip[k][c] = t;
        viaDay[k][c] = dayAt;
        viaBoard[k][c] = boardAt;
        viaAlight[k][c] = alightAt;
        if (!reached[c]) {
          reached[c] = 1;
          reachedList[reachedCount++] = c;
        }
        if (c === target) bound = a;
        return true;
      };
      const laterCallingAt = (r, boardAt, ready, p) => firstLeaving(r, boardAt, ready, INF, p) < INF;
      for (let q = 0; q < queued; q++) {
        const r = queueList[q];
        const firstPosition = queue[r];
        queue[r] = -1;
        const pattern = routePattern[r];
        const base = patternStart[pattern];
        const n = patternStart[pattern + 1] - base;
        let t = -1;
        let dayAt = 0;
        let row = -1;
        let boardAt = -1;
        let boardReady = INF;
        for (let p = firstPosition; p < n; p++) {
          const c = cid[stationOf[patternStops[base + p]]];
          if (t >= 0 && !passes(row, p)) {
            arrive(c, arrOf(days[dayAt], t, row, p), t, dayAt, boardAt, p);
            if (p === n - 1) this.#rideOn(k, t, days, dayAt, boardAt, { rowOf, arrOf, passes, cancelled, arrive, rideOns });
          } else if (t >= 0 && laterCallingAt(r, boardAt, boardReady, p)) {
            // (the trip passes this stop: the first one after it from where the rider got on that calls here)
            arrive(c, arrOf(days[found.day], found.t, found.row, p), found.t, found.day, boardAt, p);
          }
          if (p === n - 1 || !boardable[c]) continue;
          const ready = readyAt(c);
          if (ready >= INF) continue;
          const current = t >= 0 ? depOf(days[dayAt], t, row, p) : INF;
          if (ready > current) continue;
          firstLeaving(r, p, ready, current);
          if (found.t >= 0) {
            t = found.t;
            dayAt = found.day;
            row = found.row;
            boardAt = p;
            boardReady = ready;
          }
        }
      }
      for (let m = 0; m < previous; m++) boardable[prevList[m]] = 0;
      // On foot from where the vehicles of this round got to.
      for (let i = 0; i < reachedCount; i++) {
        const c = reachedList[i];
        reached[c] = 0;
        mark(c);
        for (let w = walkStart[c]; w < walkStart[c + 1]; w++) {
          const o = walkTo[w];
          const a = vk[c] + walkSeconds(walkMetres[w], pace);
          if (a < wk[o] && a < vk[o] && a < bound) {
            wk[o] = a;
            walkFrom[k][o] = c;
            mark(o);
            if (o === target) bound = a;
          }
        }
      }
      const arrival = Math.min(vk[target], wk[target]);
      if (arrival < (results.length ? results[results.length - 1].arrival - since : INF)) {
        const legs = this.#legs(k, origin, target, change, pace, days, { rowOf, arrOf, depOf, rideOns, realtime }, since);
        results.push({ rides: k, departure: departureOf(legs), arrival: since + arrival, legs });
      }
    }
    for (let m = 0; m < marks; m++) marked[markList[m]] = 0;
    b.markList = markList;
    b.prevList = prevList;
    return results;
  }

  /**
   * The connections of an answer: from `since` on, up to COUNT of them that
   * leave within HORIZON_S, in the order they leave. A search from a time
   * gives the earliest arrivals by number of rides (search); of those, one
   * with a change more is offered only where it arrives MORE_CHANGES_S
   * earlier; each then leaves as late as it can and still arrives as early
   * (latestDeparture), so that it does not begin with a long wait on the
   * way; and the next search starts a minute after the earliest of them.
   * @returns { connections: [{ departure, arrival, changes, legs }],
   *   walk: { metres, seconds } where the destination is a walk away, or
   *   null; later: the time to ask from for the next ones, or null }
   */
  connections({ from, to, since, change, pace, realtime = null }) {
    const asked = { from, to, change, pace, realtime };
    const s = this.schedule;
    const near = this.walksOf(s.stationOf[from]).find((walk) => walk.station === s.stationOf[to]);
    const walk = near ? { metres: near.metres, seconds: walkSeconds(near.metres, pace) } : null;
    const end = since + HORIZON_S;
    const found = [];
    const seen = new Set();
    // A connection is sure to be among the first once the searches have
    // passed the time it leaves: one found further ahead, as the one with the
    // fewest changes often is, may yet have others leave before it.
    const sure = (t) => found.reduce((count, connection) => count + (connection.departure < t ? 1 : 0), 0);
    for (let t = since; t <= end && sure(t) < COUNT;) {
      const kept = [];
      for (const journey of this.search({ ...asked, since: t })) {
        if (!kept.length || journey.arrival <= kept[kept.length - 1].arrival - MORE_CHANGES_S) kept.push(journey);
      }
      if (!kept.length) break;
      let next = Infinity;
      for (const journey of kept) {
        let best = journey;
        const latest = this.latestDeparture({ ...asked, since: t, arriveBy: journey.arrival, rides: journey.rides });
        if (latest !== null && latest > journey.departure) {
          // (the same arrival from that later departure, with as many rides at most)
          const again = this.search({ ...asked, since: latest }).find((other) => other.rides <= journey.rides && other.arrival <= journey.arrival);
          if (again) best = again;
        }
        next = Math.min(next, best.departure);
        if (best.departure > end) continue;
        const key = legsKey(best.legs);
        if (seen.has(key)) continue;
        seen.add(key);
        found.push({ departure: best.departure, arrival: best.arrival, changes: best.rides - 1, legs: best.legs });
      }
      t = next + 60;
    }
    found.sort((a, b) => a.departure - b.departure || a.arrival - b.arrival);
    const connections = found.slice(0, COUNT);
    return { connections, walk, later: connections.length === COUNT ? connections[COUNT - 1].departure + 60 : null };
  }

  /**
   * The latest time one can leave `from` and still get to `to` by `arriveBy`
   * with `rides` rides at most, in epoch seconds, or null: the search the
   * other way round, from the destination back, the latest trips that still
   * arrive in time. Live data counts as in search.
   */
  latestDeparture({ from, to, since, arriveBy, rides, change, pace, realtime = null }) {
    const s = this.schedule;
    const origin = this.cid[s.stationOf[from]];
    const target = this.cid[s.stationOf[to]];
    if (origin < 0 || target < 0 || origin === target) return null;
    const b = this.#buffers();
    // (the arrays of search, the other way round: by when one has to be at a
    // station to get on there, and by when to be there off a vehicle)
    const { veh: boardBy, walk: need, marked, boardable: alightable, reached, reachedList, queue, queueList, runs } = b;
    let { markList, prevList } = b;
    const { late, early } = this.#liveBounds(realtime);
    const { patternStart, patternStops, stationOf, tripStart, tripProfile, profileStart, profileTimes } = s;
    const { routePattern, patternRouteStart, visitStart, visitPattern, visitPosition, walkStart, walkTo, walkMetres, cid } = this;
    const plannedArr = (t, p) => tripStart[t] + profileTimes[profileStart[tripProfile[t]] + 2 * p];
    const plannedDep = (t, p) => tripStart[t] + profileTimes[profileStart[tripProfile[t]] + 2 * p + 1];
    const first = localDate(since);
    const days = [];
    for (let off = -1; off <= 2; off++) {
      const date = addDays(first, off);
      const index = this.dayIndex(date);
      if (index) days.push({ date, base: serviceDayStart(date) - since, index, live: realtime ? realtime.day(date) : -1 });
    }
    runs.fill(0);
    for (const { index } of days) for (let r = 0; r < this.routeCount; r++) if (index.start[r + 1] > index.start[r]) runs[r] = 1;
    const rowOf = (dayAt, t) => (dayAt.live < 0 ? -1 : realtime.row(dayAt.live, t));
    const arrOf = (dayAt, t, row, p) => dayAt.base + plannedArr(t, p) + (row < 0 ? 0 : realtime.arrDelay(row, p) ?? 0);
    const depOf = (dayAt, t, row, p) => dayAt.base + plannedDep(t, p) + (row < 0 ? 0 : realtime.depDelay(row, p) ?? 0);
    const passes = (row, p) => row >= 0 && realtime.skipped(row, p);
    const cancelled = (row) => realtime.cancelled[row] === 1;
    const found = { t: -1, day: 0, row: -1 };
    // The trip of route r that gets to position p last by `by`, later than
    // `after`: the mirror of search's firstLeaving.
    const lastArriving = (r, p, by, after) => {
      found.t = -1;
      let best = after;
      for (let d = 0; d < days.length; d++) {
        const { index, base: dayBase } = days[d];
        const list = index.trips;
        let low = index.start[r];
        let high = index.start[r + 1];
        const start = low;
        const want = by - dayBase + early[r];
        while (low < high) {
          const middle = (low + high) >> 1;
          if (plannedArr(list[middle], p) <= want) low = middle + 1;
          else high = middle;
        }
        for (let i = low - 1; i >= start; i--) {
          const other = list[i];
          if (dayBase + plannedArr(other, p) + late[r] <= best) break;
          const row = rowOf(days[d], other);
          if (row >= 0 && (cancelled(row) || passes(row, p))) continue;
          const gets = arrOf(days[d], other, row, p);
          if (gets <= by && gets > best) {
            best = gets;
            found.t = other;
            found.day = d;
            found.row = row;
          }
        }
      }
      return best;
    };

    const NEG = -INF;
    for (let k = 0; k <= rides; k++) {
      boardBy[k].fill(NEG);
      need[k].fill(NEG);
    }
    let marks = 0;
    const mark = (c) => {
      if (!marked[c]) {
        marked[c] = 1;
        markList[marks++] = c;
      }
    };
    // Round 0: at the destination, or a walk from it, by the arrival asked for.
    const by = arriveBy - since;
    need[0][target] = by;
    mark(target);
    for (let w = walkStart[target]; w < walkStart[target + 1]; w++) {
      if (walkTo[w] === origin) continue;
      need[0][walkTo[w]] = by - walkSeconds(walkMetres[w], pace);
      mark(walkTo[w]);
    }
    let latest = NEG;
    for (let k = 1; k <= rides && marks; k++) {
      boardBy[k].set(boardBy[k - 1]);
      need[k].set(need[k - 1]);
      const bk = boardBy[k];
      const nk = need[k];
      const np = need[k - 1];
      { const swap = prevList; prevList = markList; markList = swap; }
      const previous = marks;
      marks = 0;
      let queued = 0;
      for (let m = 0; m < previous; m++) {
        const c = prevList[m];
        marked[c] = 0;
        alightable[c] = 1;
        for (let v = visitStart[c]; v < visitStart[c + 1]; v++) {
          const position = visitPosition[v];
          if (position === 0) continue;
          const pattern = visitPattern[v];
          for (let r = patternRouteStart[pattern]; r < patternRouteStart[pattern + 1]; r++) {
            if (!runs[r]) continue;
            if (queue[r] < 0) {
              queue[r] = position;
              queueList[queued++] = r;
            } else if (position > queue[r]) queue[r] = position;
          }
        }
      }
      let reachedCount = 0;
      for (let q = 0; q < queued; q++) {
        const r = queueList[q];
        const last = queue[r];
        queue[r] = -1;
        const base = patternStart[routePattern[r]];
        let t = -1;
        let dayAt = 0;
        let row = -1;
        for (let p = last; p >= 0; p--) {
          const c = cid[stationOf[patternStops[base + p]]];
          if (t >= 0 && !passes(row, p)) {
            const leaves = depOf(days[dayAt], t, row, p);
            if (leaves > bk[c]) {
              bk[c] = leaves;
              if (!reached[c]) {
                reached[c] = 1;
                reachedList[reachedCount++] = c;
              }
            }
          }
          if (p === 0 || !alightable[c] || np[c] === NEG) continue;
          const current = t >= 0 ? arrOf(days[dayAt], t, row, p) : NEG;
          if (np[c] < current) continue;
          lastArriving(r, p, np[c], current);
          if (found.t >= 0) {
            t = found.t;
            dayAt = found.day;
            row = found.row;
          }
        }
      }
      for (let m = 0; m < previous; m++) alightable[prevList[m]] = 0;
      // Got on at a station: off a vehicle there the minutes to change before,
      // or off one a walk away; at the start at once, or a walk before.
      for (let i = 0; i < reachedCount; i++) {
        const c = reachedList[i];
        reached[c] = 0;
        if (c === origin && bk[c] >= 0) latest = Math.max(latest, bk[c]);
        if (bk[c] - change > nk[c]) {
          nk[c] = bk[c] - change;
          mark(c);
        }
        for (let w = walkStart[c]; w < walkStart[c + 1]; w++) {
          const o = walkTo[w];
          const seconds = walkSeconds(walkMetres[w], pace);
          if (o === origin && bk[c] - seconds >= 0) latest = Math.max(latest, bk[c] - seconds);
          if (bk[c] - change - seconds > nk[o]) {
            nk[o] = bk[c] - change - seconds;
            mark(o);
          }
        }
      }
    }
    for (let m = 0; m < marks; m++) marked[markList[m]] = 0;
    b.markList = markList;
    b.prevList = prevList;
    return latest === NEG ? null : since + latest;
  }

  /**
   * Riding on: where trip t gets to its last stop, the trips its vehicle runs
   * next (#nextInBlock) take the rider on without a change, in the same round.
   */
  #rideOn(k, t, days, dayAt, boardAt, { rowOf, arrOf, passes, cancelled, arrive, rideOns }) {
    const { date } = days[dayAt];
    const { stationOf } = this.schedule;
    for (let next = this.#nextInBlock(t, date); next >= 0; next = this.#nextInBlock(next, date)) {
      const row = rowOf(days[dayAt], next);
      if (row >= 0 && cancelled(row)) return;
      const stops = this.schedule.stopsOf(next);
      for (let p = 1; p < stops.length; p++) {
        if (passes(row, p)) continue;
        const c = this.cid[stationOf[stops[p]]];
        if (arrive(c, arrOf(days[dayAt], next, row, p), next, dayAt, 0, p)) rideOns.set(k * this.stationCount + c, { t, board: boardAt });
      }
    }
  }

  /**
   * The legs of the journey that gets to the destination in round k, traced
   * back from there through how each station was got to.
   */
  #legs(k, origin, target, change, pace, days, { rowOf, arrOf, depOf, rideOns, realtime }, since) {
    const { veh, walk, walkFrom, trip, day, board, alight } = this.buffers;
    const { stationOf } = this.schedule;
    const legs = [];
    let c = target;
    let byWalk = walk[k][c] < veh[k][c];
    for (;;) {
      if (byWalk) {
        let j = k;
        while (j > 0 && walk[j - 1][c] === walk[j][c]) j--;
        const before = walkFrom[j][c];
        if (before < 0) break;
        let metres = 0;
        for (let w = this.walkStart[before]; w < this.walkStart[before + 1]; w++) if (this.walkTo[w] === c) metres = this.walkMetres[w];
        legs.push({ walk: { from: this.station[before], to: this.station[c], metres, seconds: walkSeconds(metres, pace) } });
        c = before;
        k = j;
        // (a walk in a round starts where a vehicle of that round got to; one of round 0 at the start)
        if (j === 0) break;
        byWalk = false;
        continue;
      }
      let j = k;
      while (j > 0 && veh[j - 1][c] === veh[j][c]) j--;
      if (j === 0) break;
      const dayAt = days[day[j][c]];
      const t = trip[j][c];
      // (one ride, or one the vehicle went on from without a change: then each of its trips)
      const rides = [];
      const on = rideOns.get(j * this.stationCount + c);
      if (on) {
        for (let run = on.t, from = on.board; ; run = this.#nextInBlock(run, dayAt.date), from = 0) {
          if (run === t) {
            rides.push({ t, board: 0, alight: alight[j][c], rideOn: true });
            break;
          }
          rides.push({ t: run, board: from, alight: this.schedule.stopCount(run) - 1, rideOn: run !== on.t });
        }
      } else rides.push({ t, board: board[j][c], alight: alight[j][c], rideOn: false });
      for (let i = rides.length - 1; i >= 0; i--) {
        const ride = rides[i];
        const row = rowOf(dayAt, ride.t);
        legs.push({ ride: {
          ...ride, date: dayAt.date, dep: since + depOf(dayAt, ride.t, row, ride.board), arr: since + arrOf(dayAt, ride.t, row, ride.alight),
          depDelay: row < 0 ? null : realtime.depDelay(row, ride.board), arrDelay: row < 0 ? null : realtime.arrDelay(row, ride.alight),
        } });
      }
      c = this.cid[stationOf[this.schedule.stopsOf(rides[0].t)[rides[0].board]]];
      k = j - 1;
      const byVehicle = veh[k][c] === INF ? INF : veh[k][c] + change;
      const onFoot = walk[k][c] === INF ? INF : walk[k][c] + (k === 0 ? 0 : change);
      byWalk = onFoot <= byVehicle;
    }
    return legs.reverse();
  }

  /** The trips of route r in the order they leave. */
  tripsOfRoute(r) {
    return [...this.routeTrips.subarray(this.routeTripStart[r], this.routeTripStart[r + 1])];
  }

  /** The stations a walk away from a station (a stop index), each with the metres between their nearest platforms. */
  walksOf(station) {
    const c = this.cid[station];
    if (c === undefined || c < 0) return [];
    const walks = [];
    for (let w = this.walkStart[c]; w < this.walkStart[c + 1]; w++) walks.push({ station: this.station[this.walkTo[w]], metres: this.walkMetres[w] });
    return walks;
  }

  /**
   * The walks between stations: every platform a trip calls at, in squares
   * of the grid; for each station the nearest platform of every other one
   * within WALK_M of one of its own.
   */
  #findWalks() {
    const { patternStops, stationOf, stops } = this.schedule;
    const { lat, lon } = stops;
    const platformsOf = Array.from({ length: this.stationCount }, () => []);
    const cells = new Map();
    const seen = new Uint8Array(stationOf.length);
    for (const stop of patternStops) {
      if (seen[stop]) continue;
      seen[stop] = 1;
      platformsOf[this.cid[stationOf[stop]]].push(stop);
      const key = cellKey(Math.floor(lat[stop] / CELL), Math.floor(lon[stop] / CELL));
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(stop);
    }
    const count = new Int32Array(this.stationCount + 1);
    const to = [];
    const metres = [];
    const reach = Math.ceil(WALK_M / (CELL * 111_320));
    for (let c = 0; c < this.stationCount; c++) {
      const best = new Map();
      for (const from of platformsOf[c]) {
        const row = Math.floor(lat[from] / CELL);
        const col = Math.floor(lon[from] / CELL);
        // (a degree of longitude is the shorter the further north)
        const across = Math.ceil(WALK_M / (CELL * 111_320 * Math.cos((lat[from] * Math.PI) / 180)));
        for (let r = row - reach; r <= row + reach; r++) {
          for (let k = col - across; k <= col + across; k++) {
            for (const other of cells.get(cellKey(r, k)) ?? []) {
              const o = this.cid[stationOf[other]];
              if (o === c) continue;
              const far = metresApart(lat[from], lon[from], lat[other], lon[other]);
              if (far <= WALK_M && !(best.get(o) <= far)) best.set(o, far);
            }
          }
        }
      }
      count[c + 1] = best.size;
      for (const [o, far] of best) {
        to.push(o);
        metres.push(Math.round(far));
      }
    }
    for (let c = 0; c < this.stationCount; c++) count[c + 1] += count[c];
    this.walkStart = count;
    this.walkTo = Int32Array.from(to);
    this.walkMetres = Uint16Array.from(metres);
  }
}
