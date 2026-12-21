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

const metresApart = (lat1, lon1, lat2, lon2) => Math.hypot((lon2 - lon1) * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180), lat2 - lat1) * 111_320;
const cellKey = (row, col) => (row + 10_000) * 40_000 + col + 20_000;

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
