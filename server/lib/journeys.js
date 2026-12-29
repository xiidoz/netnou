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
//   - walks: the stations one can walk to from each, with the metres of the
//     way, as the import has found them (walks.js): how long a walk takes
//     goes by those and the rider's pace (walkSeconds).
// It is meant to run in a thread of its own (journeys-worker.js), which lays
// a Schedule over the bytes of the dataset the server already has.

import { CHANGE_MIN, countedMetres, ONCE_A_DAY_S, PACE, PACES, paceOf, reachOf, WALK, walkOf, WALKS, walkSeconds } from '../../public/panel.js';
import { AROUND_THE_CLOCK_S } from './facts.js';
import { addDays, localClock, localDate, momentOf, serviceDayStart } from './time.js';
import { RIDES } from './timetable.js';

/** How many connections one answer holds. */
export const COUNT = 5;
/** How many it holds at most beside them (`also`, connections). */
const ALSO_COUNT = 2 * COUNT;
// Of those that are there by a time, only the last few are of interest: one
// who has to be somewhere by nine does not look for all the ways to be early.
export const LAST_COUNT = 3;
// How far back the first look for the last connections before a time goes,
// in seconds; each further one goes back twice as far (#lastLeaving).
const LAST_SPAN_S = 1800;
/** By when a night is over: what leaves before 5 in the morning is the end of one, as for a stop's last departure (endsDay in facts.js). */
const DAWN = '0500';
/** The most rides a connection may have. */
export const MAX_RIDES = 8;
/** How much earlier a connection with one change more has to arrive to be offered as well, in seconds. */
export const MORE_CHANGES_S = 600;
/** How far ahead of the time asked for connections may leave, in seconds. */
export const HORIZON_S = 86_400;

// (the walking paces and the longest walks are those the page has in its
// settings, and a walk takes as long as the page says one from where the rider
// is does, #430)
export { countedMetres, PACE, PACES, paceOf, reachOf, WALK, walkOf, walkSeconds };

/**
 * The walks to the stations close by (nearbyStations in timetable.js) at a
 * pace, for the departures of a stop with theirs (#430): station → { metres,
 * minutes }, as a walk of a connection says them.
 */
export function walksTo(near, pace) {
  return new Map(near.map(({ station, metres }) => [station, { metres: countedMetres(metres), minutes: walkSeconds(metres, pace) / 60 }]));
}

/** Later than any time of a search, which counts in seconds from the time asked for. */
const INF = 0x3fffffff;
/** How many service days the trips of each route are kept for at once (dayIndex): the four a search looks at, and the one after, where an answer goes on into it. */
const DAYS_KEPT = 5;
/** For how many stations the lower bounds are kept at once, to them or from them (lowerBounds): two for each search for connections. */
const BOUNDS_KEPT = 8;

/** A typed array of the same kind twice as long, with the same beginning. */
const grow = (array) => {
  const longer = new array.constructor(2 * array.length);
  longer.set(array);
  return longer;
};

/**
 * What each hop of one trip counts for in the lower bounds (lowerBounds),
 * into hop[0 … n - 2]: from the latest it leaves any stop up to the hop to the
 * soonest it gets to any stop after it, no less than 0. Over any ride on the
 * trip the hops add up to no more than the ride takes, also where its times
 * go back on the way (where it is at a stop before it left the one before).
 * @param leaves (p) when it leaves stop p; gets (p) when it gets to stop p:
 *   its arrival there, or its departure where that is earlier
 */
function tripHops(n, leaves, gets, hop) {
  let soonest = INF;
  for (let p = n - 1; p >= 1; p--) {
    soonest = Math.min(soonest, gets(p));
    hop[p - 1] = soonest;
  }
  let latest = -INF;
  for (let p = 0; p + 1 < n; p++) {
    latest = Math.max(latest, leaves(p));
    hop[p] = Math.max(0, hop[p] - latest);
  }
}

/** The latest a trip of n stops leaves any of them, and the soonest it gets to any but the first (as tripHops): for riding on. */
const latestLeaving = (n, leaves) => {
  let latest = -INF;
  for (let p = 0; p < n; p++) latest = Math.max(latest, leaves(p));
  return latest;
};
const soonestAfterFirst = (n, gets) => {
  let soonest = INF;
  for (let p = 1; p < n; p++) soonest = Math.min(soonest, gets(p));
  return soonest;
};

/**
 * The hops (#findHops, kept as the hops into each station) as the hops out
 * of each: to other[e] by hop[e], the place of the hop among those into it,
 * for start[c] ≤ e < start[c + 1].
 */
function hopsOut(n, { start, other }) {
  const out = new Int32Array(n + 1);
  for (let e = 0; e < other.length; e++) out[other[e] + 1]++;
  for (let c = 0; c < n; c++) out[c + 1] += out[c];
  const next = out.slice(0, n);
  const to = new Int32Array(other.length);
  const hop = new Int32Array(other.length);
  for (let b = 0; b < n; b++) {
    for (let e = start[b]; e < start[b + 1]; e++) {
      const i = next[other[e]]++;
      to[i] = b;
      hop[i] = e;
    }
  }
  return { start: out, other: to, hop };
}

/** Whether a journey waits on the way for the morning: it takes over AROUND_THE_CLOCK_S longer than the way does (`usual`, in seconds). */
const waits = ({ departure, arrival }, usual) => arrival - departure > usual + AROUND_THE_CLOCK_S;

/** When a journey leaves: its first ride, less the walk to it. */
function departureOf(legs) {
  let before = 0;
  for (const { ride, walk } of legs) {
    if (ride) return ride.dep - before;
    before += walk.seconds;
  }
  return null;
}

/**
 * The changes of a connection, from one ride to the next that is no riding
 * on: { ride, change }, the ride one gets on, and it as missed() takes it.
 */
export function changesOf(schedule, { departure, arrival, legs }) {
  const rides = legs.flatMap(({ ride }) => (ride ? [ride] : []));
  const stopAt = (t, p) => schedule.stopsOf(t)[p];
  return rides.flatMap((ride, k) => {
    if (!k || ride.rideOn) return [];
    const off = rides[k - 1];
    return [{ ride, change: { from: stopAt(ride.t, ride.board), off: stopAt(off.t, off.alight), since: departure, arrived: off.arr, dep: ride.dep, arrival } }];
  });
}

/** What tells one connection from another: its rides and walks. */
function legsKey(legs) {
  return legs.map(({ ride, walk }) => (ride ? `${ride.t}_${ride.date} ${ride.board}-${ride.alight}` : `${walk.from}-${walk.to}`)).join(',');
}

export class Journeys {
  /**
   * @param schedule a Schedule (timetable.js), or a Timetable
   * @param rideKinds the kind of each route of the feed as its place in RIDES,
   *   for the searches that leave some out (`without`): a Timetable has it,
   *   a Schedule does not
   */
  constructor(schedule, rideKinds = schedule.rideKinds) {
    this.schedule = schedule;
    this.rideKinds = rideKinds ?? null;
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
    // (and the station of each stop of a pattern, side by side with patternStops)
    this.stationAt = new Int32Array(patternStops.length);
    for (let k = 0; k < patternStops.length; k++) this.stationAt[k] = this.cid[stationOf[patternStops[k]]];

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

    // Routes. A trip joins the first route of its pattern that is of its kind
    // and none of whose trips it overtakes: leaving no stop and getting to none
    // before the trip ahead of it does. Trips of one set of running times never
    // overtake. (Of one kind each, a search leaves out a kind by its routes.)
    const keepsBehind = (ahead, behind, n) => {
      if (tripProfile[ahead] === tripProfile[behind]) return true;
      const a = profileStart[tripProfile[ahead]];
      const b = profileStart[tripProfile[behind]];
      const later = tripStart[behind] - tripStart[ahead];
      for (let k = 0; k < 2 * n; k++) if (later + profileTimes[b + k] < profileTimes[a + k]) return false;
      return true;
    };
    this.patternRouteStart = new Int32Array(patternCount + 1);
    const routeOfTrip = new Int32Array(tripCount);
    let routeCount = 0;
    const lastOf = []; // (the last trip of each route of the pattern so far)
    for (let p = 0; p < patternCount; p++) {
      this.patternRouteStart[p] = routeCount;
      const n = patternStart[p + 1] - patternStart[p];
      lastOf.length = 0;
      for (let k = first[p]; k < first[p + 1]; k++) {
        const t = ofPattern[k];
        let r = 0;
        while (r < lastOf.length && (this.#kindOf(lastOf[r]) !== this.#kindOf(t) || !keepsBehind(lastOf[r], t, n))) r++;
        lastOf[r] = t;
        routeOfTrip[t] = routeCount + r;
      }
      routeCount += lastOf.length;
    }
    this.patternRouteStart[patternCount] = routeCount;
    this.routeCount = routeCount;
    this.routePattern = new Int32Array(routeCount);
    for (let p = 0; p < patternCount; p++) this.routePattern.fill(p, this.patternRouteStart[p], this.patternRouteStart[p + 1]);
    // (the trips of each route in the order they joined it)
    this.routeTripStart = new Int32Array(routeCount + 1);
    for (let t = 0; t < tripCount; t++) this.routeTripStart[routeOfTrip[t] + 1]++;
    for (let r = 0; r < routeCount; r++) this.routeTripStart[r + 1] += this.routeTripStart[r];
    this.routeTrips = new Int32Array(tripCount);
    {
      const next = this.routeTripStart.slice(0, routeCount);
      for (let k = 0; k < tripCount; k++) this.routeTrips[next[routeOfTrip[ofPattern[k]]]++] = ofPattern[k];
    }
    this.routeKind = Uint8Array.from({ length: routeCount }, (_, r) => this.#kindOf(this.routeTrips[this.routeTripStart[r]]));

    // Each station's visits: the patterns that call at it and where.
    const visits = new Int32Array(this.stationCount + 1);
    for (let k = 0; k < patternStops.length; k++) visits[this.cid[stationOf[patternStops[k]]] + 1]++;
    for (let c = 0; c < this.stationCount; c++) visits[c + 1] += visits[c];
    this.visitStart = visits;
    this.visitPattern = new Int32Array(patternStops.length);
    this.visitPosition = new Uint16Array(patternStops.length);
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
    this.#takeWalks();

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
    this.hops = this.#findHops(first, ofPattern);
    // (the latest any trip calls anywhere, in seconds from the start of its service day; none calls before it starts)
    this.lastTime = 0;
    for (let t = 0; t < tripCount; t++) {
      const n = patternStart[tripPattern[t] + 1] - patternStart[tripPattern[t]];
      this.lastTime = Math.max(this.lastTime, tripStart[t] + profileTimes[profileStart[tripProfile[t]] + 2 * n - 1]);
    }
    this.liveHops = { realtime: null, hops: this.hops };
    this.kept = new Map();
    this.days = new Map();
    this.live = { realtime: null, late: new Int32Array(this.routeCount), early: new Int32Array(this.routeCount) };
    this.noDelays = this.live;
  }

  /**
   * The hops of trips between stations, for the lower bounds of a search
   * (lowerBounds): for every two stations that a trip calls at one right
   * after the other, the least time any trip takes from the one to the
   * other as planned – from its departure to its arrival at the next stop,
   * or to its departure there where that is earlier (tripHops). Riding on
   * (#rideOn) is a hop as well: from where a trip ends to the second stop of
   * any trip its vehicle runs later, from the latest the one leaves to the
   * soonest the other gets anywhere (none where that is earlier). In seconds,
   * up to 65535; as the hops into each station.
   */
  #findHops(first, ofPattern) {
    const { patternStart, patternStops, stationOf, tripProfile, profileStart, profileTimes } = this.schedule;
    const patternCount = patternStart.length - 1;
    const { cid } = this;
    // The least time of each hop of each pattern, over the running times of its trips.
    const least = new Int32Array(patternStops.length).fill(INF);
    const seen = new Int32Array(profileStart.length).fill(-1);
    let hop = new Int32Array(64);
    for (let p = 0; p < patternCount; p++) {
      const base = patternStart[p];
      const n = patternStart[p + 1] - base;
      while (hop.length < n) hop = new Int32Array(2 * hop.length);
      for (let k = first[p]; k < first[p + 1]; k++) {
        const profile = tripProfile[ofPattern[k]];
        if (seen[profile] === p) continue;
        seen[profile] = p;
        const at = profileStart[profile];
        tripHops(n, (i) => profileTimes[at + 2 * i + 1], (i) => Math.min(profileTimes[at + 2 * i], profileTimes[at + 2 * i + 1]), hop);
        for (let i = 0; i + 1 < n; i++) if (hop[i] < least[base + i]) least[base + i] = hop[i];
      }
    }
    // Riding on: from the last stop of a trip to the second of each one after it in its block.
    const ridesOn = new Map(); // station → [the station a vehicle comes from, seconds]
    const s = this.schedule;
    const gets = (t) => (p) => Math.min(s.schedArr(t, p), s.schedDep(t, p));
    const ends = (t) => {
      const n = s.stopCount(t);
      return { station: cid[stationOf[s.stopsOf(t)[n - 1]]], at: latestLeaving(n, (p) => s.schedDep(t, p)) };
    };
    for (const trips of this.blockTrips.values()) {
      const latest = new Map(); // station where an earlier trip ends → the latest it leaves anywhere
      const pairs = new Map();
      for (const t of trips) {
        if (s.stopCount(t) > 1) {
          const to = cid[stationOf[s.stopsOf(t)[1]]];
          const leaves = soonestAfterFirst(s.stopCount(t), gets(t));
          for (const [from, arrives] of latest) {
            if (from === to) continue;
            const key = from * this.stationCount + to;
            pairs.set(key, Math.min(pairs.get(key) ?? INF, Math.max(0, leaves - arrives)));
          }
        }
        const end = ends(t);
        latest.set(end.station, Math.max(latest.get(end.station) ?? -INF, end.at));
      }
      for (const [key, seconds] of pairs) {
        const to = key % this.stationCount;
        if (!ridesOn.has(to)) ridesOn.set(to, []);
        ridesOn.get(to).push([Math.floor(key / this.stationCount), seconds]);
      }
    }
    // Into each station, by its visits: from the station before, once each, the least time.
    const n = this.stationCount;
    const { visitStart, visitPattern, visitPosition, stationAt } = this;
    const start = new Int32Array(n + 1);
    let other = new Int32Array(1 << 20);
    let seconds = new Int32Array(1 << 20);
    let kept = 0;
    const slot = new Int32Array(n).fill(-1); // (where a station is among those into the one at hand, or -1)
    const add = (a, hop) => {
      if (slot[a] >= 0) {
        if (hop < seconds[slot[a]]) seconds[slot[a]] = hop;
        return;
      }
      if (kept === other.length) {
        other = grow(other);
        seconds = grow(seconds);
      }
      slot[a] = kept;
      other[kept] = a;
      seconds[kept++] = hop;
    };
    for (let b = 0; b < n; b++) {
      start[b] = kept;
      for (let v = visitStart[b]; v < visitStart[b + 1]; v++) {
        if (visitPosition[v] === 0) continue;
        const k = patternStart[visitPattern[v]] + visitPosition[v] - 1;
        if (stationAt[k] !== b) add(stationAt[k], least[k]);
      }
      for (const [a, hop] of ridesOn.get(b) ?? []) add(a, hop);
      for (let e = start[b]; e < kept; e++) slot[other[e]] = -1;
    }
    start[n] = kept;
    return { start, other: other.subarray(0, kept), seconds: Uint16Array.from(seconds.subarray(0, kept), (hop) => Math.min(hop, 65_535)) };
  }

  /**
   * The hops with the live data: where a trip, by its delays, gets from one
   * stop to the next quicker than any as planned, or a vehicle from the end
   * of one trip to the second stop of its next one (riding on), that hop
   * takes as long as it does then (tripHops: no longer than any ride on it,
   * also where its times go back). A ride that by the live data gets
   * somewhere before it left is not looked for.
   */
  #hopsWith(realtime) {
    if (!realtime) return this.hops;
    if (this.liveHops.realtime === realtime) return this.liveHops.hops;
    const hops = { ...this.hops, seconds: this.hops.seconds.slice() };
    const lower = (a, b, seconds) => {
      if (a === b) return;
      const s = Math.max(0, seconds);
      for (let e = hops.start[b]; e < hops.start[b + 1]; e++) {
        if (hops.other[e] === a) {
          if (s < hops.seconds[e]) hops.seconds[e] = s;
          break;
        }
      }
    };
    const s = this.schedule;
    const stationAt = (t, p) => this.cid[s.stationOf[s.stopsOf(t)[p]]];
    // (when trip t calls at position p by the live data of its row: arrival, departure)
    const arr = (t, row, p) => s.schedArr(t, p) + (row < 0 ? 0 : realtime.arrDelay(row, p) ?? 0);
    const dep = (t, row, p) => s.schedDep(t, p) + (row < 0 ? 0 : realtime.depDelay(row, p) ?? 0);
    const reaches = (t, row, p) => Math.min(arr(t, row, p), dep(t, row, p));
    const ridingOn = (t, row, next, nextRow) => {
      if (s.stopCount(next) < 2) return;
      const end = s.stopCount(t) - 1;
      const leaves = latestLeaving(end + 1, (p) => dep(t, row, p));
      lower(stationAt(t, end), stationAt(next, 1), soonestAfterFirst(s.stopCount(next), (p) => reaches(next, nextRow, p)) - leaves);
    };
    let hop = (this.hopScratch ??= new Int32Array(64));
    for (let d = 0; d < realtime.dates.length; d++) {
      const date = realtime.dates[d];
      for (let row = realtime.dayStart[d]; row < realtime.dayStart[d + 1]; row++) {
        if (realtime.cancelled[row] === 1) continue;
        const t = realtime.trip[row];
        const n = s.stopCount(t);
        while (hop.length < n) hop = this.hopScratch = new Int32Array(2 * hop.length);
        tripHops(n, (p) => dep(t, row, p), (p) => reaches(t, row, p), hop);
        for (let p = 0; p + 1 < n; p++) lower(stationAt(t, p), stationAt(t, p + 1), hop[p]);
        const next = this.#nextInBlock(t, date);
        if (next >= 0) ridingOn(t, row, next, realtime.row(d, next));
        const before = this.#previousInBlock(t, date);
        if (before >= 0) ridingOn(before, realtime.row(d, before), t, row);
      }
    }
    this.liveHops = { realtime, hops };
    return hops;
  }

  /**
   * Lower bounds on the time from every station to the given one, in
   * seconds – or, `outward`, from the given one to every other. However a
   * rider goes, by trips and by walks of up to `longest` minutes, it takes at
   * least this long, also with the live data – but not counting the minutes to
   * change. A search leaves out what cannot beat a connection it has by them.
   * Kept for a few stations.
   */
  lowerBounds(station, pace, longest, realtime = null, outward = false) {
    const hops = this.#hopsWith(realtime);
    if (this.kept.hops !== hops) {
      this.kept = new Map();
      this.kept.hops = hops;
    }
    const key = `${outward ? 'from' : 'to'} ${station} ${pace} ${longest}`;
    let time = this.kept.get(key);
    if (time) return time;
    const { start, other, seconds } = hops;
    const { walkStart, walkTo, walkMetres } = this;
    const n = this.stationCount;
    // (the hops out of each station, for the bounds outward: the same with the live data, but for their seconds)
    const out = outward ? (this.hopsOut ??= hopsOut(n, this.hops)) : null;
    time = new Int32Array(n).fill(INF);
    // (walkSeconds, here)
    const perMinute = 50 * (PACES.includes(pace) ? pace : PACE);
    const furthest = reachOf(longest, pace);
    // A heap of the stations to go on from, the nearest first; where each is in it, -1 where it is not.
    const heap = (this.heap ??= new Int32Array(n));
    const at = (this.heapAt ??= new Int32Array(n).fill(-1));
    let size = 0;
    const up = (i, c) => {
      const tc = time[c];
      while (i > 0) {
        const parent = (i - 1) >> 1;
        const above = heap[parent];
        if (time[above] <= tc) break;
        heap[i] = above;
        at[above] = i;
        i = parent;
      }
      heap[i] = c;
      at[c] = i;
    };
    const reach = (c, t) => {
      if (t >= time[c]) return;
      time[c] = t;
      if (at[c] < 0) {
        at[c] = size;
        up(size++, c);
      } else up(at[c], c);
    };
    reach(station, 0);
    while (size) {
      const c = heap[0];
      at[c] = -1;
      const last = heap[--size];
      if (size) {
        // (the last one down from the top)
        let i = 0;
        const tl = time[last];
        for (;;) {
          let child = 2 * i + 1;
          if (child >= size) break;
          if (child + 1 < size && time[heap[child + 1]] < time[heap[child]]) child++;
          if (time[heap[child]] >= tl) break;
          heap[i] = heap[child];
          at[heap[i]] = i;
          i = child;
        }
        heap[i] = last;
        at[last] = i;
      }
      const tc = time[c];
      if (out) for (let e = out.start[c]; e < out.start[c + 1]; e++) reach(out.other[e], tc + seconds[out.hop[e]]);
      else for (let e = start[c]; e < start[c + 1]; e++) reach(other[e], tc + seconds[e]);
      for (let w = walkStart[c]; w < walkStart[c + 1] && walkMetres[w] <= furthest; w++) reach(walkTo[w], tc + Math.ceil((walkMetres[w] * 3) / perMinute) * 60);
    }
    if (this.kept.size >= BOUNDS_KEPT) this.kept.delete(this.kept.keys().next().value);
    this.kept.set(key, time);
    return time;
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
      const r = this.#routeOf(realtime.trip[row]);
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

  /** For each trip its route: made when first asked for, as a search needs it not (routeOf). */
  get routeOfTrip() {
    if (!this.routeOfTripMade) {
      this.routeOfTripMade = new Int32Array(this.schedule.tripPattern.length);
      for (let r = 0; r < this.routeCount; r++) for (let k = this.routeTripStart[r]; k < this.routeTripStart[r + 1]; k++) this.routeOfTripMade[this.routeTrips[k]] = r;
    }
    return this.routeOfTripMade;
  }

  /** The route of trip t: of those of its pattern, the one it is in. */
  #routeOf(t) {
    const pattern = this.schedule.tripPattern[t];
    for (let r = this.patternRouteStart[pattern]; r < this.patternRouteStart[pattern + 1] - 1; r++) {
      if (this.routeTrips.subarray(this.routeTripStart[r], this.routeTripStart[r + 1]).includes(t)) return r;
    }
    return this.patternRouteStart[pattern + 1] - 1;
  }

  /** The kind of trip t, as its place in RIDES. */
  #kindOf(t) {
    return this.rideKinds ? this.rideKinds[this.schedule.tripRoute[t]] : 0;
  }

  /**
   * What a search without some kinds (`without`, of RIDES) leaves out: marks
   * in `runs` the routes with a trip on any of its days that it does not, and
   * returns whether it leaves out trip t.
   */
  #leaveOut(without, runs, days) {
    const out = new Uint8Array(RIDES.length);
    if (this.rideKinds) for (const kind of without) if (RIDES.includes(kind)) out[RIDES.indexOf(kind)] = 1;
    runs.fill(0);
    for (const { index } of days) for (let r = 0; r < this.routeCount; r++) if (index.start[r + 1] > index.start[r] && !out[this.routeKind[r]]) runs[r] = 1;
    return (t) => out[this.#kindOf(t)] === 1;
  }

  /** The trip the vehicle of trip t runs next on service day `date` (by its block_id), or -1. */
  #nextInBlock(t, date) {
    const block = this.schedule.tripBlock?.[t] ?? -1;
    if (block < 0) return -1;
    const trips = this.blockTrips.get(block);
    for (let k = trips.indexOf(t) + 1; k < trips.length; k++) if (this.schedule.runsOn(trips[k], date)) return trips[k];
    return -1;
  }

  /** The trip the vehicle of trip t runs before it on service day `date`, or -1: whose next trip (#nextInBlock) it is. */
  #previousInBlock(t, date) {
    const block = this.schedule.tripBlock?.[t] ?? -1;
    if (block < 0) return -1;
    const trips = this.blockTrips.get(block);
    for (let k = trips.indexOf(t) - 1; k >= 0; k--) if (this.schedule.runsOn(trips[k], date)) return trips[k];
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
      // for latestDeparture: by when one has to be at a station off a vehicle
      need: rounds(),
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
   * @param longest how many minutes a walk may take at most (WALKS in panel.js)
   * @param first how many the walk before the first ride may take, where that is another; 0 for none
   * @param realtime a Snapshot (snapshot.js) or null
   * @returns [{ rides, departure, arrival, legs }]: departure and arrival in
   *   epoch seconds; legs { ride: { t, date, board, alight, dep, arr, rideOn,
   *   depDelay, arrDelay } } or { walk: { from, to, metres, seconds } }, from
   *   and to stations; dep and arr as expected, the delays in them apart (null
   *   where none is reported: the answer tells that from on time)
   * @param arriveBy only journeys that arrive by then are looked for (epoch
   *   seconds), or null
   * @param rides the most rides to look for
   * @param without the kinds of transport not to ride, of RIDES (timetable.js)
   * @param apart a journey with more rides is looked for only where it
   *   arrives this many seconds earlier than the last one found, at least
   */
  search({ from, to, since, change, pace, longest = WALK, first: firstWalk = longest, realtime = null, arriveBy = null, rides = MAX_RIDES, apart = 0, without = [] }) {
    const s = this.schedule;
    const origin = this.cid[s.stationOf[from]];
    const target = this.cid[s.stationOf[to]];
    if (origin === undefined || target === undefined || origin < 0 || target < 0 || origin === target) return [];
    // A station is looked into only where one could still get from it to the
    // destination in time, by the lower bounds of the time to get there: before
    // the earliest arrival found so far, and by `arriveBy` (A*, with RAPTOR's
    // rounds: what is left out could not have become a connection).
    const toTarget = this.lowerBounds(target, pace, longest, realtime);
    const { lastTime } = this;
    const { tripBlock } = s;
    const b = this.#buffers();
    const { veh, walk, walkFrom, trip: viaTrip, day: viaDay, board: viaBoard, alight: viaAlight, marked, markList, prevList, boardable, reached, reachedList, queue, queueList, runs } = b;
    const { late, early } = this.#liveBounds(realtime);
    const { patternStart, tripStart, tripProfile, profileStart, profileTimes } = s;
    const { routePattern, patternRouteStart, visitStart, visitPattern, visitPosition, walkStart, walkTo, walkMetres, stationAt } = this;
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
    const leftOut = this.#leaveOut(without, runs, days);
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
    // cannot leave sooner. Sets found (trip, day, row, and its place in the
    // day's list) and returns its departure, or `before` where there is none.
    // Where `before` is when the trip the rider is on leaves (at place `on`
    // of the list of day `onDay`), of that day's trips only one before it can
    // be the first after `ready` as planned.
    const found = { t: -1, day: 0, row: -1, at: 0 };
    const firstLeaving = (r, p, ready, before, serves = -1, onDay = -1, on = 0) => {
      found.t = -1;
      let best = before;
      for (let d = 0; d < days.length; d++) {
        const { index, base: dayBase } = days[d];
        // (no trip of the day leaves that late; none of it or the days after leaves earlier than the best)
        if (dayBase + lastTime + late[r] < ready) continue;
        if (dayBase - early[r] >= best) break;
        const list = index.trips;
        let low = index.start[r];
        let high = index.start[r + 1];
        const end = high;
        const want = ready - dayBase - late[r];
        // (the route's trips that day keep their order: the last leaves too early, or the first too late)
        if (low === end || plannedDep(list[end - 1], p) < want || dayBase + plannedDep(list[low], p) - early[r] >= best) continue;
        if (d === onDay) {
          // (the one the rider is on is planned to leave no earlier than `want`; the one before it, sooner)
          high = on;
          if (low === on || plannedDep(list[on - 1], p) < want) low = on;
        }
        while (low < high) {
          const middle = (low + high) >> 1;
          if (plannedDep(list[middle], p) < want) low = middle + 1;
          else high = middle;
        }
        for (let i = low; i < end; i++) {
          const planned = dayBase + plannedDep(list[i], p);
          if (planned - early[r] >= best) break;
          const other = list[i];
          const row = rowOf(days[d], other);
          if (row >= 0 && (cancelled(row) || passes(row, p) || (serves >= 0 && passes(row, serves)))) continue;
          const leaves = row < 0 ? planned : planned + (realtime.depDelay(row, p) ?? 0);
          if (leaves >= ready && leaves < best) {
            best = leaves;
            found.t = other;
            found.day = d;
            found.row = row;
            found.at = i;
          }
        }
      }
      return best;
    };

    // (what a journey has to arrive by, in seconds from `since`)
    const atMost = arriveBy === null ? INF : arriveBy - since;

    for (let k = 0; k <= rides; k++) {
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
    const direct = this.#allTheWay(origin, target, pace);
    const furthest = reachOf(longest, pace);
    const firstReach = firstWalk ? reachOf(firstWalk, pace) : -1;
    walk[0][origin] = 0;
    walkFrom[0][origin] = -1;
    mark(origin);
    for (let w = walkStart[origin]; w < walkStart[origin + 1] && walkMetres[w] <= firstReach; w++) {
      const o = walkTo[w];
      const seconds = walkSeconds(walkMetres[w], pace);
      if (o === target || seconds >= direct) continue;
      walk[0][o] = seconds;
      walkFrom[0][o] = origin;
      mark(o);
    }

    let bound = INF; // the earliest arrival at the destination so far
    let wanted = INF; // what a journey with more rides has to arrive by: apart before the last one found
    const rideOns = new Map(); // round * stations + station → the ride a vehicle went on from: { t, board, day }
    const results = [];
    for (let k = 1; k <= rides && marks; k++) {
      veh[k].set(veh[k - 1]);
      walk[k].set(walk[k - 1]);
      const vk = veh[k];
      const wk = walk[k];
      const vp = veh[k - 1];
      const wp = walk[k - 1];
      // (how soon one can get on at a station reached in the round before: after the minutes to change, but at the start at once)
      const readyAt = (c) => Math.min(vp[c] === INF ? INF : vp[c] + change, wp[c] === INF ? INF : wp[c] + (k === 1 ? 0 : change));
      // (whether one at station c at a could still get to the destination by
      // the earliest arrival so far – earlier, at the destination itself – and
      // by `arriveBy`; another way to an arrival as early is looked into, for
      // latestDeparture)
      const inTime = (c, a) => {
        const by = a + toTarget[c];
        return by <= atMost && by <= wanted && (by < bound || (by === bound && c !== target));
      };
      // (the stations got to in the round before, but not those of no use any
      // more: got to before the destination was, or one as early as now)
      const useless = (c) => !inTime(c, Math.min(vp[c], wp[c]));
      let previous = 0;
      for (let m = 0; m < marks; m++) {
        const c = markList[m];
        marked[c] = 0;
        if (!useless(c)) prevList[previous++] = c;
      }
      marks = 0;
      let queued = 0;
      for (let m = 0; m < previous; m++) {
        const c = prevList[m];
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
        if (a >= vk[c] || !inTime(c, a)) return false;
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
        // (the start of the trip on its day, from `since`, where its running times are, and its place in the day's list)
        let tripAt = 0;
        let times = 0;
        let on = 0;
        for (let p = firstPosition; p < n; p++) {
          const c = stationAt[base + p];
          if (t >= 0 && !passes(row, p)) {
            arrive(c, tripAt + profileTimes[times + 2 * p] + (row < 0 ? 0 : realtime.arrDelay(row, p) ?? 0), t, dayAt, boardAt, p);
            if (p === n - 1 && tripBlock?.[t] >= 0) this.#rideOn(k, t, days, dayAt, boardAt, { rowOf, arrOf, passes, cancelled, leftOut, arrive, rideOns });
          } else if (t >= 0 && laterCallingAt(r, boardAt, boardReady, p)) {
            // (the trip passes this stop: the first one after it from where the rider got on that calls here)
            arrive(c, arrOf(days[found.day], found.t, found.row, p), found.t, found.day, boardAt, p);
          }
          if (p === n - 1 || !boardable[c] || useless(c)) continue;
          const ready = readyAt(c);
          if (ready >= INF) continue;
          const current = t >= 0 ? tripAt + profileTimes[times + 2 * p + 1] + (row < 0 ? 0 : realtime.depDelay(row, p) ?? 0) : INF;
          if (ready > current) continue;
          firstLeaving(r, p, ready, current, -1, t >= 0 ? dayAt : -1, on);
          if (found.t >= 0) {
            t = found.t;
            dayAt = found.day;
            row = found.row;
            on = found.at;
            boardAt = p;
            boardReady = ready;
            tripAt = days[dayAt].base + tripStart[t];
            times = profileStart[tripProfile[t]];
          }
        }
      }
      for (let m = 0; m < previous; m++) boardable[prevList[m]] = 0;
      // On foot from where the vehicles of this round got to.
      for (let i = 0; i < reachedCount; i++) {
        const c = reachedList[i];
        reached[c] = 0;
        mark(c);
        for (let w = walkStart[c]; w < walkStart[c + 1] && walkMetres[w] <= furthest; w++) {
          const o = walkTo[w];
          const seconds = walkSeconds(walkMetres[w], pace);
          if (seconds >= direct) continue;
          const a = vk[c] + seconds;
          if (a < wk[o] && a < vk[o] && inTime(o, a)) {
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
        wanted = arrival - apart;
      }
    }
    for (let m = 0; m < marks; m++) marked[markList[m]] = 0;
    return results;
  }

  /**
   * The connections of an answer: from `since` on, up to COUNT of them that
   * leave within HORIZON_S, in the order they leave (#leaving).
   *
   * A rider need not start at the stop itself, but may be near it (#449):
   * then they may be too far from the stop that a connection walks to first,
   * or have another one close by. The server cannot tell, and is not to; so
   * every answer has beside its connections (`also`) what such a rider needs
   * more: where some begin with a walk, those without one that leave in the
   * same time, though another leaves later and arrives earlier; where there
   * are none, those that begin with a walk up to twice as long as the longest
   * one wanted, of half an hour at the most. So where none is there by the
   * time asked for, or that night: the last ones of these.
   *
   * With `arriveBy` they are the last LAST_COUNT that are there by the end of
   * that minute and leave from `since` on; where none is, those from `since`
   * on, as without it. With `before` they are the last COUNT that leave
   * before then, from `since` on; with both, those of them that are there in
   * time as well. None of either leaves more than HORIZON_S before that time.
   * With `night`, a date (yyyymmdd), they are the last LAST_COUNT of the
   * night from it to the next (#endOf); where the last one has left, those
   * from `since` on, and where there is no last one, those from midnight.
   *
   * A ride one changes to has `stranded` where missing it leaves nothing more
   * that night (missed).
   * @returns { connections: [{ departure, arrival, changes, legs }],
   *   also: the like of them,
   *   walk: { metres, seconds } where the destination is a walk of no more
   *   than `longest` minutes away, or of the longest one can set where there
   *   is no connection, or null; later: the time to ask from for the next ones, or null;
   *   earlier: the time to ask for those before (`before`), or null where
   *   none leaves from `since` on;
   *   inTime: with `arriveBy` alone, whether these are there by then;
   *   last: with `night`, { until } or { after }: what comes after these
   *   (#after), or after those beside them; { gone: true }; or { allNight: true } }
   */
  connections(question) {
    const answer = this.#listed(question);
    this.#strand([...answer.connections, ...answer.also], question);
    return answer;
  }

  #listed({ from, to, since, change, pace, longest = WALK, realtime = null, arriveBy = null, before = null, night = null, without = [] }) {
    const s = this.schedule;
    const near = this.walksOf(s.stationOf[from]).find((walk) => walk.station === s.stationOf[to]);
    const allTheWay = near ? { metres: near.metres, seconds: walkSeconds(near.metres, pace) } : null;
    const asked = { from, to, change, pace, longest, realtime, without };
    const walkWithin = (minutes) => (allTheWay && allTheWay.seconds <= minutes * 60 ? allTheWay : null);
    const further = Math.min(2 * longest, WALKS.at(-1));
    const asOf = since;
    let least = since;
    let more = {};
    let lastFurther = null; // of those that begin with a longer walk, the last ones asked for, where there are none without
    // The last `count` that leave by `until`, as an answer has them.
    const lastBy = (until, count, inTime = asked) => {
      const { found, all } = this.#lastLeaving(inTime, until, least, count, allTheWay);
      const listed = new Set(found.map(({ legs }) => legsKey(legs)));
      const also = found.some(({ legs }) => legs[0].walk)
        ? this.#lastLeaving({ ...inTime, first: 0 }, until, least, count, allTheWay).found.filter(({ legs }) => !listed.has(legsKey(legs)))
        : [];
      return { connections: found, also, walk: walkWithin(longest), later: before ?? (found.length ? found.at(-1).departure + 60 : null), earlier: all ? null : found[0].departure };
    };
    if (night !== null) {
      let end = this.#endOf(night, asked, since);
      let far = false;
      if (end.last === null && further > longest) {
        const other = this.#endOf(night, { ...asked, first: further }, since);
        far = other.last !== null;
        if (far) end = other;
      }
      if (end.gone || end.allNight) {
        if (end.allNight) least = Math.max(since, momentOf(addDays(night, 1), '0000'));
        more = { last: end };
      } else if (end.last === null) return { connections: [], also: [], walk: walkWithin(WALKS.at(-1)), later: null, earlier: null, last: { until: null } };
      else {
        const reach = far ? { ...asked, first: further } : asked;
        least = Math.max(since, end.last - HORIZON_S);
        const last = end.after ? { after: end.after } : this.#after({ departure: end.last, arrival: end.there }, reach);
        if (!far) return { ...lastBy(end.last, LAST_COUNT, { ...asked, arriveBy: end.by }), last };
        const { found } = this.#lastLeaving({ ...reach, arriveBy: end.by }, end.last, least, LAST_COUNT, allTheWay);
        return { connections: [], also: found, walk: walkWithin(WALKS.at(-1)), later: null, earlier: null, last };
      }
    } else if (arriveBy !== null || before !== null) {
      // (by the minute, as times are shown)
      const inTime = arriveBy === null ? asked : { ...asked, arriveBy: arriveBy - (arriveBy % 60) + 59 };
      least = Math.max(since, (before ?? arriveBy) - HORIZON_S);
      if (before !== null) return lastBy(before - 1, COUNT, inTime);
      const until = this.#latestBy(asked, inTime.arriveBy, least);
      const answer = until === null ? null : lastBy(until, LAST_COUNT, inTime);
      if (answer?.connections.length) return { ...answer, inTime: true };
      if (further > longest) {
        const reach = { ...asked, first: further };
        const latest = this.#latestBy(reach, inTime.arriveBy, least);
        const { found } = latest === null ? { found: [] } : this.#lastLeaving({ ...reach, arriveBy: inTime.arriveBy }, latest, least, LAST_COUNT, allTheWay);
        if (found.length) lastFurther = found;
      }
      more = { inTime: false };
    }
    since = least;
    const end = since + HORIZON_S;
    const connections = this.#leaving(asked, since, end, COUNT, allTheWay);
    const later = connections.length === COUNT ? connections[COUNT - 1].departure + 60 : null;
    let also = [];
    if (lastFurther) also = lastFurther;
    else if (!connections.length) {
      if (further > longest) also = this.#leaving({ ...asked, first: further }, since, end, COUNT, allTheWay);
    } else if (connections.some(({ legs }) => legs[0].walk)) {
      const listed = new Set(connections.map(({ legs }) => legsKey(legs)));
      also = this.#leaving({ ...asked, first: 0 }, since, later === null ? end : later - 1, ALSO_COUNT, allTheWay).filter(({ legs }) => !listed.has(legsKey(legs)));
    }
    return { connections, also, walk: walkWithin(connections.length ? longest : WALKS.at(-1)), later, earlier: least > asOf ? least : null, ...more };
  }

  /**
   * The latest time one can leave from `least` on and be there by
   * `arriveBy`, or null (latestDeparture). Looked for in ever longer
   * stretches before that time: mostly it is no long way, and a search of a
   * few hours costs a small part of one of a whole day.
   */
  #latestBy(asked, arriveBy, least) {
    for (let span = LAST_SPAN_S; ; span *= 2) {
      const since = Math.max(least, arriveBy - span);
      const latest = since > arriveBy ? null : this.latestDeparture({ ...asked, since, arriveBy, rides: MAX_RIDES });
      if (latest !== null || since >= arriveBy || since === least) return latest;
    }
  }

  /** When the first connection of a list from `since` on leaves (as #leaving has it), of what a search from then on has found, or null where none does within HORIZON_S. */
  #firstLeaving(journeys, asked, since) {
    let next = Infinity;
    let before = Infinity;
    for (const { rides, departure, arrival } of journeys) {
      if (arrival > before - MORE_CHANGES_S) continue;
      before = arrival;
      next = Math.min(next, this.latestDeparture({ ...asked, since, arriveBy: arrival, rides, after: departure }) ?? departure);
    }
    return next <= since + HORIZON_S ? next : null;
  }

  /**
   * Where the connections of a night end: before the longest of the pauses in
   * it that are over AROUND_THE_CLOCK_S long and begin from `since` on, each
   * either over midnight or one that begins before DAWN, as the last
   * departure of a stop is told (facts.js).
   *
   * The pauses are those between arrivals: who asks for the last one wants to
   * be there that night, and one that leaves at 0:30 and waits at a change
   * for the first train of the morning is no such one. As each is over two
   * hours long, midnight, 2:00, 4:00 or DAWN is in it: the last
   * connection that is there by then is the one before it. It is the same one
   * at each of these times that is in the same pause.
   * @param night the date the night is the end of (yyyymmdd)
   * @returns { last, there, by }: when the last one leaves, or null where
   *   nothing is there that day, when it is there, and a time by which all of
   *   that night are there and none of the later ones, with `after` where
   *   that is all there is to say of those (#after): the last one before the
   *   pause has left, but others are still there before DAWN, and the last of these is the one; { gone: true } where
   *   none is; { allNight: true } where there is no such pause
   */
  #endOf(night, asked, since) {
    const morning = momentOf(night, DAWN);
    const midnight = momentOf(addDays(night, 1), '0000');
    const dawn = momentOf(addDays(night, 1), DAWN);
    const soonest = (question) => this.search({ ...asked, ...question }).reduce((first, { arrival }) => Math.min(first, arrival), Infinity);
    const pauses = [];
    for (const t of [midnight, midnight + AROUND_THE_CLOCK_S, midnight + 2 * AROUND_THE_CLOCK_S, dawn]) {
      const last = this.#latestBy(asked, t, morning);
      if (pauses.length && pauses.at(-1).last === last) continue;
      if (last === null) {
        if (t === midnight) pauses.push({ last, there: null });
        continue;
      }
      const there = soonest({ since: last, arriveBy: t });
      if (there >= dawn) continue;
      // (it goes on that night after a day without any)
      if (pauses.at(-1)?.last === null) pauses.pop();
      const by = there + AROUND_THE_CLOCK_S;
      if (soonest({ since: last + 60, arriveBy: by }) === Infinity) pauses.push({ last, there, by });
    }
    if (!pauses.length) return { allNight: true };
    const ahead = pauses.filter(({ last }) => last === null || last >= since);
    if (!ahead.length) {
      const last = since > dawn ? null : this.#latestBy(asked, dawn, since);
      return last === null ? { gone: true } : { last, by: dawn, after: dawn };
    }
    if (ahead.length === 1) return ahead[0];
    const length = ({ last, there }) => soonest({ since: last + 60 }) - there;
    return ahead.map((pause) => [pause, length(pause)]).reduce((one, other) => (other[1] > one[1] ? other : one))[0];
  }

  /**
   * What comes after the last connection of a night: `until`, when the next
   * one leaves, or null where none does within HORIZON_S; or, where that one
   * leaves that night still and waits for the morning on the way, `after`:
   * the full hour that all of the later ones arrive after.
   */
  #after({ departure: last, arrival: lastThere }, asked) {
    const journeys = this.search({ ...asked, since: last + 60, apart: MORE_CHANGES_S });
    const departure = this.#firstLeaving(journeys, asked, last + 60);
    if (departure === null) return { until: null };
    const arrival = journeys.reduce((first, journey) => Math.min(first, journey.arrival), Infinity);
    if (this.#endsNight(last, departure) && !waits({ departure, arrival }, lastThere - last)) return { until: departure };
    const before = arrival - 60;
    return { after: before - (before % 60) - Number(localClock(before).slice(2)) * 60 };
  }

  /** Whether nothing leaving from one time to another is the end of a night: over AROUND_THE_CLOCK_S, and over midnight or from before DAWN on. */
  #endsNight(from, to) {
    return to - from > AROUND_THE_CLOCK_S && (localClock(from) < DAWN || localDate(from) !== localDate(to));
  }

  /**
   * What missing changes of connections between two stops leaves: for each
   * null, or, where nothing more is there that night, { until, arrival }: when
   * the first vehicle of the next one leaves, and when one is there; { until:
   * null } where none leaves within HORIZON_S; and { arrival } alone where one
   * leaves that night still and waits for the morning on the way.
   *
   * It is said to somebody who may then not get home, so it has to be true:
   * any other way counts, also by a kind of transport they leave out, from
   * where they get on as from where they got off, with a walk as long as one
   * can set and the least time to change. That night ends at midnight, or
   * AROUND_THE_CLOCK_S after the connection is there where that is later (or
   * that is after midnight, before DAWN). A search back from the destination
   * tells that for all the changes of a connection at once: first within
   * AROUND_THE_CLOCK_S, as mostly there is another one soon, then in ever
   * longer stretches until that night ends.
   * When one is there (`arrival`) is by what the rider has set, as the page
   * then lists the next one; where that has none within a day, by any other way.
   * Nothing is said on the last day of the timetable, which does not know what
   * goes after midnight.
   * @param changes [{ from: the stop one gets on at, off: the one got off
   *   at, arrived: when, dep: when the ride leaves; since, arrival: when its
   *   connection leaves and is there }]
   * @param change the least time to change they have set, `longest` the longest walk, and `without` the kinds they leave out
   */
  missed({ from: start, to, changes, change: least, pace, longest = WALK, realtime = null, without = [] }) {
    const { stationOf } = this.schedule;
    const asked = { to, change: CHANGE_MIN * 60, pace, longest: WALKS.at(-1), realtime };
    const left = new Map(); // change → where one still is, and from when on, too late for it
    const connections = new Map(); // of each connection: when it leaves, is there and its night ends, and its changes
    for (const change of changes) {
      const { from, off, dep, arrived, arrival } = change;
      const places = [{ from, since: dep + 60 }];
      // (where one got off: so late that the walk to it takes too long)
      if (stationOf[from] !== stationOf[off]) places.push({ from: off, since: Math.max(arrived, dep - this.#onFoot(off, from, pace)) + 60 });
      const soon = arrival + AROUND_THE_CLOCK_S;
      const end = localClock(arrival) < DAWN ? soon : Math.max(soon, momentOf(addDays(localDate(arrival), 1), '0000'));
      if (localDate(end) > this.schedule.dates.at(-1)) continue;
      left.set(change, places);
      const key = `${change.since} ${arrival}`;
      if (!connections.has(key)) connections.set(key, { since: change.since, arrival, end, those: [] });
      connections.get(key).those.push(change);
    }
    for (const { since, arrival, end, those } of connections.values()) {
      for (let span = AROUND_THE_CLOCK_S, by = 0; by < end; span *= 2) {
        by = Math.min(arrival + span, end);
        const places = those.flatMap((change) => (left.get(change) ?? []).map((place) => ({ ...place, change })));
        if (!places.length) break;
        this.latestDeparture({ ...asked, from: start, since, arriveBy: by, rides: MAX_RIDES, places }).forEach((there, k) => there && left.delete(places[k].change));
      }
    }
    return changes.map((change) => {
      if (!left.has(change)) return null;
      // (from where one got off, the stop one gets on at is one of those one can walk to)
      const { from, since } = left.get(change).at(-1);
      const next = this.#firstThere({ ...asked, from }, since, change.arrival);
      if (!next) return { until: null };
      // (with these none is there sooner)
      const usual = this.#firstThere({ ...asked, change: least, longest, without, from }, since, next.arrival - 60);
      const { arrival } = usual?.arrival - change.dep < ONCE_A_DAY_S ? usual : next;
      if (!this.#endsNight(change.dep, next.departure) || waits(next, change.arrival - change.dep)) return { arrival };
      // (one with fewer changes may leave before it, and be there later)
      const then = Math.max(since, next.departure - AROUND_THE_CLOCK_S);
      const rest = { ...asked, from, arriveBy: next.arrival + AROUND_THE_CLOCK_S };
      const journeys = this.search({ ...rest, since: then, apart: MORE_CHANGES_S });
      const departure = Math.min(next.departure, this.#firstLeaving(journeys, rest, then) ?? Infinity);
      // (when the vehicle leaves, not when one sets out for it on foot)
      return { until: Math.min(...this.search({ ...rest, since: departure }).map(({ legs }) => legs.find(({ ride }) => ride).ride.dep)), arrival };
    });
  }

  /**
   * Of the connections that leave from `since` on, and are there after
   * `late` only, the first to be there: { departure, arrival }, leaving as
   * late as it can for that, or null where none leaves within HORIZON_S.
   * Looked for back from the destination, in ever longer stretches: at night
   * little goes, and what goes in the evening before, which a search from
   * then on has to go through, does not get there.
   */
  #firstThere(asked, since, late) {
    let by = late;
    let departure = null;
    for (let span = AROUND_THE_CLOCK_S; departure === null; span *= 2) {
      if (span > 2 * HORIZON_S) return null;
      by = late + span;
      departure = this.latestDeparture({ ...asked, since, arriveBy: by, rides: MAX_RIDES });
    }
    for (;;) {
      const arrival = this.search({ ...asked, since: departure, arriveBy: by }).reduce((first, journey) => Math.min(first, journey.arrival), by);
      by = arrival - 1;
      const sooner = this.latestDeparture({ ...asked, since, arriveBy: by, rides: MAX_RIDES });
      if (sooner === null) return departure <= since + HORIZON_S ? { departure, arrival } : null;
      departure = sooner;
    }
  }

  /**
   * Mark the rides of connections one changes to whose miss leaves nothing
   * more that night (`stranded`, missed). Mostly another of them leaves the
   * same station later, and is there soon after: that spares the search.
   */
  #strand(connections, { from, to, change: least, pace, longest, realtime = null, without }) {
    const { stationOf } = this.schedule;
    const boarded = new Map(); // station → [{ dep, arrival }], of the connections: when one leaves there, and is at the end
    for (const { legs, arrival } of connections) {
      for (const { ride } of legs) {
        if (!ride) continue;
        const at = stationOf[this.schedule.stopsOf(ride.t)[ride.board]];
        if (!boarded.has(at)) boarded.set(at, []);
        boarded.get(at).push({ dep: ride.dep, arrival });
      }
    }
    const alone = new Map(); // key → { change, rides }: a change that several of them make is looked into once
    for (const { ride, change } of connections.flatMap((connection) => changesOf(this.schedule, connection))) {
      const { from: at, off, dep, arrival } = change;
      if (boarded.get(stationOf[at]).some((other) => other.dep > dep + 60 && other.arrival <= arrival + AROUND_THE_CLOCK_S)) continue;
      const key = `${at} ${off} ${dep} ${arrival}`;
      if (!alone.has(key)) alone.set(key, { change, rides: [] });
      alone.get(key).rides.push(ride);
    }
    if (!alone.size) return;
    const found = this.missed({ from, to, change: least, pace, longest, realtime, without, changes: [...alone.values()].map(({ change }) => change) });
    [...alone.values()].forEach(({ rides }, k) => found[k] && rides.forEach((ride) => (ride.stranded = found[k])));
  }

  /** How long the walk from one stop to another takes, in seconds, or Infinity where there is none. */
  #onFoot(from, to, pace) {
    const near = this.walksOf(this.schedule.stationOf[from]).find(({ station }) => station === this.schedule.stationOf[to]);
    return near ? walkSeconds(near.metres, pace) : Infinity;
  }

  /**
   * The last `count` connections that leave by `until` and from `least` on,
   * in the order they leave: looked for in stretches from the end back, each
   * of them forwards as any list is (#leaving), so that a connection is the
   * same one in every list, whatever it was asked by.
   * @returns { found: [connection], all: whether none leaves before these }
   */
  #lastLeaving(asked, until, least, count, allTheWay) {
    let found = [];
    let end = until;
    for (let span = LAST_SPAN_S; end >= least && found.length < count; span *= 2) {
      const start = Math.max(least, end - span + 1);
      found = [...this.#leaving(asked, start, end, Infinity, allTheWay), ...found];
      end = start - 1;
    }
    // (whether any leaves before those, one search tells: from `least` on one is there earlier than they are)
    const all = found.length <= count && (end < least || !this.search({ ...asked, since: least, arriveBy: found[0].arrival - 60, apart: INF }).length);
    return { found: found.slice(-count), all };
  }

  /**
   * Up to `count` connections that leave from `since` to `end`, in the order
   * they leave. A search from a time gives the earliest arrivals by number of
   * rides (search); of those, one with a change more is offered only where it
   * arrives MORE_CHANGES_S earlier; each then leaves as late as it can and
   * still arrives as early (latestDeparture), so that it does not begin with a
   * long wait on the way; and the next search starts a minute after the
   * earliest of them.
   * @param asked the question as search takes it, but for the time
   * @param allTheWay the walk to the destination, { metres, seconds }, or null: none one walks as far for
   */
  #leaving(asked, since, end, count, allTheWay) {
    const found = [];
    const seen = new Set();
    // A connection is sure to be among the first once the searches have
    // passed the time it leaves: one found further ahead, as the one with the
    // fewest changes often is, may yet have others leave before it.
    const sure = (t) => found.reduce((sum, connection) => sum + (connection.departure < t ? 1 : 0), 0);
    for (let t = since; t <= end && sure(t) < count;) {
      const kept = [];
      // (one with a change more is looked for only where it arrives MORE_CHANGES_S earlier)
      for (const journey of this.search({ ...asked, since: t, apart: MORE_CHANGES_S })) {
        if (!kept.length || journey.arrival <= kept[kept.length - 1].arrival - MORE_CHANGES_S) kept.push(journey);
      }
      if (!kept.length) break;
      let next = Infinity;
      for (const journey of kept) {
        let best = journey;
        const latest = this.latestDeparture({ ...asked, since: t, arriveBy: journey.arrival, rides: journey.rides, after: journey.departure });
        if (latest !== null) {
          // (the same arrival from that later departure, with as many rides at
          // most – none with fewer arrives as early, as the search from t found)
          const again = this.search({ ...asked, since: latest, arriveBy: journey.arrival, rides: journey.rides }).find((other) => other.rides <= journey.rides && other.arrival <= journey.arrival);
          if (again) best = again;
        }
        next = Math.min(next, best.departure);
        if (best.departure > end) continue;
        // (two walks that are as long together as the one all the way spare nobody anything: as one such, #allTheWay)
        const walked = best.legs.reduce((seconds, leg) => seconds + (leg.walk?.seconds ?? 0), 0);
        if (allTheWay && walked > 0 && walked >= allTheWay.seconds) continue;
        const key = legsKey(best.legs);
        if (seen.has(key)) continue;
        seen.add(key);
        found.push({ departure: best.departure, arrival: best.arrival, changes: best.rides - 1, legs: best.legs });
      }
      t = next + 60;
    }
    found.sort((a, b) => a.departure - b.departure || a.arrival - b.arrival);
    return found.slice(0, count);
  }

  /**
   * The latest time one can leave `from` and still get to `to` by `arriveBy`
   * with `rides` rides at most, in epoch seconds, or null: the search the
   * other way round, from the destination back, the latest trips that still
   * arrive in time. Live data counts as in search.
   * @param after only a departure later than this is of interest (epoch
   *   seconds), or null: where there is none, null
   * @param places [{ from: a stop on the way, since }]: with these the answer
   *   is whether one can leave each of them at that time or later and still
   *   be there in time, as a list; of those one can get to leaving `from` at
   *   `since` (missed)
   */
  latestDeparture({ from, to, since, arriveBy, rides, change, pace, longest = WALK, first: firstWalk = longest, realtime = null, after = null, places = null, without = [] }) {
    const s = this.schedule;
    const origin = this.cid[s.stationOf[from]];
    const target = this.cid[s.stationOf[to]];
    if (origin < 0 || target < 0 || origin === target) return places && places.map(() => false);
    // Of interest are only departures no earlier than `least`: the latest
    // found so far, later than `after`, and no earlier than `since` (in
    // seconds from `since`, as all times here). A station is looked into
    // only where one could be there leaving then: no sooner than `least`
    // and the lower bound of the time from `from` to it.
    let least = Math.max(0, after === null ? 0 : after - since + 1);
    const away = this.lowerBounds(origin, pace, Math.max(longest, firstWalk), realtime, true);
    const b = this.#buffers();
    // (the arrays of search, the other way round: by when one has to be at a
    // station to get on there, and by when to be there off a vehicle)
    const { veh: boardBy, need, marked, boardable: alightable, reached, reachedList, queue, queueList, runs } = b;
    let { markList, prevList } = b;
    const { late, early } = this.#liveBounds(realtime);
    const { patternStart, tripStart, tripProfile, profileStart, profileTimes } = s;
    const { routePattern, patternRouteStart, visitStart, visitPattern, visitPosition, walkStart, walkTo, walkMetres, stationAt } = this;
    const plannedArr = (t, p) => tripStart[t] + profileTimes[profileStart[tripProfile[t]] + 2 * p];
    const plannedDep = (t, p) => tripStart[t] + profileTimes[profileStart[tripProfile[t]] + 2 * p + 1];
    const first = localDate(since);
    const days = [];
    for (let off = -1; off <= 2; off++) {
      const date = addDays(first, off);
      const index = this.dayIndex(date);
      if (index) days.push({ date, base: serviceDayStart(date) - since, index, live: realtime ? realtime.day(date) : -1 });
    }
    const leftOut = this.#leaveOut(without, runs, days);
    const rowOf = (dayAt, t) => (dayAt.live < 0 ? -1 : realtime.row(dayAt.live, t));
    const depOf = (dayAt, t, row, p) => dayAt.base + plannedDep(t, p) + (row < 0 ? 0 : realtime.depDelay(row, p) ?? 0);
    const passes = (row, p) => row >= 0 && realtime.skipped(row, p);
    const cancelled = (row) => realtime.cancelled[row] === 1;
    const found = { t: -1, day: 0, row: -1 };
    const { lastTime } = this;
    const { tripBlock } = s;
    // The trip of route r that gets to position p last by `by`, later than
    // `after`: the mirror of search's firstLeaving.
    const lastArriving = (r, p, by, after) => {
      found.t = -1;
      let best = after;
      for (let d = days.length - 1; d >= 0; d--) {
        const { index, base: dayBase } = days[d];
        // (every trip of the day gets there too late; none of it or the days before later than the best)
        if (dayBase - early[r] > by) continue;
        if (dayBase + lastTime + late[r] <= best) break;
        const list = index.trips;
        let low = index.start[r];
        let high = index.start[r + 1];
        const start = low;
        const want = by - dayBase + early[r];
        // (the route's trips that day keep their order: the first gets there too late, or the last too early)
        if (low === high || plannedArr(list[low], p) > want || dayBase + plannedArr(list[high - 1], p) + late[r] <= best) continue;
        while (low < high) {
          const middle = (low + high) >> 1;
          if (plannedArr(list[middle], p) <= want) low = middle + 1;
          else high = middle;
        }
        for (let i = low - 1; i >= start; i--) {
          const planned = dayBase + plannedArr(list[i], p);
          if (planned + late[r] <= best) break;
          const other = list[i];
          const row = rowOf(days[d], other);
          if (row >= 0 && (cancelled(row) || passes(row, p))) continue;
          const gets = row < 0 ? planned : planned + (realtime.arrDelay(row, p) ?? 0);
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
    if (by < least) return places && places.map(() => false);
    // (no walk is as long as the one all the way from the start; from a place on the way one may walk further, and may walk alone)
    const direct = places ? INF : this.#allTheWay(origin, target, pace);
    const furthest = reachOf(longest, pace);
    const firstReach = firstWalk ? reachOf(firstWalk, pace) : -1;
    const eitherReach = Math.max(furthest, firstReach);
    need[0][target] = by;
    mark(target);
    for (let w = walkStart[target]; w < walkStart[target + 1] && walkMetres[w] <= furthest; w++) {
      const o = walkTo[w];
      const seconds = walkSeconds(walkMetres[w], pace);
      if ((o === origin && !places) || seconds >= direct) continue;
      const at = by - seconds;
      if (at < least) continue;
      need[0][o] = at;
      mark(o);
    }
    // (on a vehicle that leaves there; or on foot to another stop, or to the
    // destination: by when to be off a vehicle is with the minutes to change)
    const canLeave = (k, place) => {
      const c = this.cid[s.stationOf[place.from]];
      return Math.max(boardBy[k][c], need[k][c] + (need[0][c] === NEG ? change : 0)) >= place.since - since;
    };
    let latest = NEG;
    let k = 1;
    for (; k <= rides && marks && !places?.every((place) => canLeave(k - 1, place)); k++) {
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
      // (one can get on at station c when a vehicle leaves there then)
      const getOn = (c, leaves) => {
        if (leaves <= bk[c] || leaves < least + away[c]) return;
        bk[c] = leaves;
        if (!reached[c]) {
          reached[c] = 1;
          reachedList[reachedCount++] = c;
        }
      };
      for (let q = 0; q < queued; q++) {
        const r = queueList[q];
        const last = queue[r];
        queue[r] = -1;
        const base = patternStart[routePattern[r]];
        let t = -1;
        let dayAt = 0;
        let row = -1;
        // (the start of the trip on its day, from `since`, and where its running times are)
        let tripAt = 0;
        let times = 0;
        for (let p = last; p >= 0; p--) {
          const c = stationAt[base + p];
          if (t >= 0 && !passes(row, p)) getOn(c, tripAt + profileTimes[times + 2 * p + 1] + (row < 0 ? 0 : realtime.depDelay(row, p) ?? 0));
          if (p === 0 || !alightable[c] || np[c] === NEG) continue;
          const current = t >= 0 ? tripAt + profileTimes[times + 2 * p] + (row < 0 ? 0 : realtime.arrDelay(row, p) ?? 0) : NEG;
          if (np[c] < current) continue;
          lastArriving(r, p, np[c], current);
          if (found.t >= 0) {
            t = found.t;
            dayAt = found.day;
            row = found.row;
            tripAt = days[dayAt].base + tripStart[t];
            times = profileStart[tripProfile[t]];
          }
        }
        // (the trip taken from its second stop on, and one could have been on its vehicle before: #rideOn the other way round)
        if (t >= 0 && tripBlock?.[t] >= 0) this.#rideBack(t, days, dayAt, { rowOf, depOf, passes, cancelled, leftOut, getOn });
      }
      for (let m = 0; m < previous; m++) alightable[prevList[m]] = 0;
      // Got on at a station: off a vehicle there the minutes to change before,
      // or off one a walk away; at the start at once, or a walk before.
      for (let i = 0; i < reachedCount; i++) {
        const c = reachedList[i];
        reached[c] = 0;
        if (c === origin && bk[c] >= 0) latest = Math.max(latest, bk[c]);
        if (!places) least = Math.max(least, latest);
        if (bk[c] - change > nk[c] && bk[c] - change >= least + away[c]) {
          nk[c] = bk[c] - change;
          mark(c);
        }
        for (let w = walkStart[c]; w < walkStart[c + 1] && walkMetres[w] <= eitherReach; w++) {
          const o = walkTo[w];
          const seconds = walkSeconds(walkMetres[w], pace);
          if (seconds >= direct) continue;
          if (o === origin && walkMetres[w] <= firstReach && bk[c] - seconds >= 0) latest = Math.max(latest, bk[c] - seconds);
          if (!places) least = Math.max(least, latest);
          if (walkMetres[w] > furthest) continue;
          if (bk[c] - change - seconds > nk[o] && bk[c] - change - seconds >= least + away[o]) {
            nk[o] = bk[c] - change - seconds;
            mark(o);
          }
        }
      }
    }
    for (let m = 0; m < marks; m++) marked[markList[m]] = 0;
    b.markList = markList;
    b.prevList = prevList;
    if (places) return places.map((place) => canLeave(k - 1, place));
    return latest === NEG || (after !== null && since + latest <= after) ? null : since + latest;
  }

  /**
   * Riding on: where trip t gets to its last stop, the trips its vehicle runs
   * next (#nextInBlock) take the rider on without a change, in the same round.
   */
  #rideOn(k, t, days, dayAt, boardAt, { rowOf, arrOf, passes, cancelled, leftOut, arrive, rideOns }) {
    const { date } = days[dayAt];
    const { stationOf } = this.schedule;
    for (let next = this.#nextInBlock(t, date); next >= 0; next = this.#nextInBlock(next, date)) {
      if (leftOut(next)) return;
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
   * Riding on the other way round (latestDeparture): where trip t is taken
   * from its second stop on, one can have got on any trip its vehicle runs
   * before it (#previousInBlock) and stayed on – as #rideOn takes a rider on
   * from a trip that gets to its last stop. Gets on (getOn) at their stops.
   */
  #rideBack(t, days, dayAt, { rowOf, depOf, passes, cancelled, leftOut, getOn }) {
    const { date } = days[dayAt];
    const { stationOf } = this.schedule;
    for (let before = this.#previousInBlock(t, date); before >= 0; before = this.#previousInBlock(before, date)) {
      if (leftOut(before)) return;
      const row = rowOf(days[dayAt], before);
      // (a cancelled trip takes nobody on; nor one that passes its last stop, but the trips before it go through)
      if (row >= 0 && cancelled(row)) return;
      const stops = this.schedule.stopsOf(before);
      const last = stops.length - 1;
      if (passes(row, last)) continue;
      for (let p = 0; p < last; p++) if (!passes(row, p)) getOn(this.cid[stationOf[stops[p]]], depOf(days[dayAt], before, row, p));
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

  /**
   * How long the walk all the way takes, in seconds, where the destination
   * is a walk away from the start, else INF: a connection with a walk as long
   * would spare the rider nothing, so none is looked for by way of one. Also
   * where it is longer than any the rider wants.
   */
  #allTheWay(origin, target, pace) {
    for (let w = this.walkStart[origin]; w < this.walkStart[origin + 1]; w++) if (this.walkTo[w] === target) return walkSeconds(this.walkMetres[w], pace);
    return INF;
  }

  /** The stations a walk away from a station (a stop index), each with the metres of the way, nearest first. */
  walksOf(station) {
    const c = this.cid[station];
    if (c === undefined || c < 0) return [];
    const walks = [];
    for (let w = this.walkStart[c]; w < this.walkStart[c + 1]; w++) walks.push({ station: this.station[this.walkTo[w]], metres: this.walkMetres[w] });
    return walks;
  }

  /**
   * The walks between stations as the dataset has them, by the numbers of the
   * search: of each station the nearest first, so that a search has seen all
   * it takes at the first one that is too long (reachOf).
   */
  #takeWalks() {
    const { start, to, metres } = this.schedule.walks;
    const n = this.stationCount;
    this.walkStart = new Int32Array(n + 1);
    for (let c = 0; c < n; c++) this.walkStart[c + 1] = this.walkStart[c] + start[this.station[c] + 1] - start[this.station[c]];
    this.walkTo = new Int32Array(this.walkStart[n]);
    this.walkMetres = new Uint16Array(this.walkStart[n]);
    for (let c = 0; c < n; c++) {
      const from = start[this.station[c]] - this.walkStart[c];
      for (let w = this.walkStart[c]; w < this.walkStart[c + 1]; w++) {
        this.walkTo[w] = this.cid[to[from + w]];
        this.walkMetres[w] = metres[from + w];
      }
    }
  }

}
