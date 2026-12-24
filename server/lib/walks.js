// The walks between stations (#449): which stations one can walk to from each,
// and how long the way is. The import finds them on the footpaths of
// OpenStreetMap (footpaths.js), as it finds the routes of the vehicles, and
// keeps them from one timetable to the next. The search for connections, the
// departures of the stops close by and an open connection all take them from
// the dataset.

import { Numbers, readDataset, writeDataset } from './dataset.js';
import { ON_FOOT_M } from '../../public/footpaths.js';
import { estimated } from '../../public/panel.js';

/** The longest way that is kept, in metres: half an hour at the fastest pace a rider can set. */
export const LONGEST_WALK_M = 3500;

// Bump when the rules below change: the walks kept are then found anew.
const WALKS_VERSION = 1;

const M_PER_DEG = 111_320;
// Stations are taken by squares of this many degrees, each on the network of its surroundings.
const BLOCK = 0.25;
// The squares the platforms are looked up by, in degrees.
const CELL = 0.02;
const STEP = 20_000; // (how many stations between two words on how far it is)
// A platform further than this from the others of its station, in metres, is a
// mistake of the timetable, or a place that has its name from another: of the
// 248,000 stations of Germany two have one, and in the next largest all are
// within 3.2 km of each other.
const STATION_M = 5000;

/**
 * The platforms of each station that a trip calls at: those of the station
 * with stop index i are list[start[i]] to list[start[i + 1] - 1]. Without
 * those that lie far from the others (STATION_M).
 * @param stops, called the stops { lat, lon, parent }, and those of all stop sequences
 */
export function platformsByStation({ lat, lon, parent }, called) {
  const seen = new Uint8Array(parent.length);
  for (const stop of called) seen[stop] = 1;
  const start = new Int32Array(parent.length + 1);
  const stationOf = (stop) => (parent[stop] >= 0 ? parent[stop] : stop);
  for (let stop = 0; stop < seen.length; stop++) if (seen[stop]) start[stationOf(stop) + 1]++;
  for (let i = 0; i < parent.length; i++) start[i + 1] += start[i];
  const next = start.slice(0, parent.length);
  const list = new Int32Array(start[parent.length]);
  for (let stop = 0; stop < seen.length; stop++) if (seen[stop]) list[next[stationOf(stop)]++] = stop;

  const near = (p, q) => Math.hypot(lat[p] - lat[q], (lon[p] - lon[q]) * Math.cos((lat[p] * Math.PI) / 180)) * M_PER_DEG <= STATION_M;
  let count = 0;
  for (let i = 0, from = 0; i < parent.length; i++) {
    let own = list.subarray(from, start[i + 1]);
    from = start[i + 1];
    // (around the one that has the most of them near it)
    if (!own.every((stop) => near(own[0], stop))) own = Array.from(own, (stop) => own.filter((other) => near(stop, other))).reduce((most, some) => (some.length > most.length ? some : most));
    list.set(own, count);
    count += own.length;
    start[i + 1] = count;
  }
  return { start, list: list.slice(0, count) };
}

/**
 * The walks between all stations of a timetable that a trip calls at: from
 * each to the others whose way is no longer than `longest` metres, between
 * those two of their platforms with the shortest way. Where neither has a
 * footpath near it, or only one, the way is reckoned from the straight line
 * (estimated in public/panel.js).
 * @param data a dataset, or its { stops, patterns }
 * @param footpaths Footpaths, or null where there are none: all ways are reckoned then
 * @param kept { file, fetchedAt, scope }: where the walks are kept from one
 *   import to the next, and the reading of OpenStreetMap they belong to
 * @returns { start, to, metres }: from the station with stop index i one walks
 *   to the stations to[start[i]] to to[start[i + 1] - 1], nearest first
 */
export function buildWalks({ stops, patterns }, { footpaths = null, longest = LONGEST_WALK_M, kept = null, onProgress = () => {} } = {}) {
  const { lat, lon, parent } = stops;
  const count = parent.length;
  const platforms = platformsByStation(stops, patterns.stops);
  const stations = [];
  for (let i = 0; i < count; i++) if (platforms.start[i + 1] > platforms.start[i]) stations.push(i);
  const ofStation = (station) => platforms.list.subarray(platforms.start[station], platforms.start[station + 1]);

  // Every walk both ways, as it is found.
  const found = { from: new Numbers(), to: new Numbers(), metres: new Numbers() };
  const add = (from, to, metres) => {
    found.from.push(from);
    found.to.push(to);
    found.metres.push(metres);
  };

  // A station is told by where its platforms are: with the same places it has the same walks.
  const about = kept && JSON.stringify([WALKS_VERSION, kept.fetchedAt, kept.scope, longest]);
  const keyOf = (station) => Array.from(ofStation(station), (stop) => `${Math.round(lat[stop] * 1e7)} ${Math.round(lon[stop] * 1e7)}`).sort().join(' ');
  const keys = kept ? stations.map(keyOf) : [];
  const known = kept ? addKept(kept.file, about, stations, keys, add) : new Set();
  const fresh = stations.filter((station) => !known.has(station));
  const isFresh = new Uint8Array(count);
  for (const station of fresh) isFresh[station] = 1;
  onProgress(`finding the walks of ${fresh.length} station${fresh.length === 1 ? '' : 's'}${known.size ? `, ${known.size} kept from before` : ''}`);

  // The platforms by place.
  const cells = new Map();
  const cellKey = (row, col) => row * 100_000 + col;
  const rowOf = (degrees) => Math.floor(degrees / CELL);
  const stationOf = (stop) => (parent[stop] >= 0 ? parent[stop] : stop);
  for (const stop of platforms.list) {
    const key = cellKey(rowOf(lat[stop]), rowOf(lon[stop]));
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(stop);
  }
  /** Hands every platform in the squares that a rectangle touches to `take`. */
  const within = ([south, west, north, east], take) => {
    for (let r = rowOf(south); r <= rowOf(north); r++) for (let c = rowOf(west); c <= rowOf(east); c++) for (const stop of cells.get(cellKey(r, c)) ?? []) take(stop);
  };
  /** The rectangle around some stops and so many metres beyond them. */
  const around = (list, metres) => {
    let [south, west, north, east] = [90, 180, -90, -180];
    for (const stop of list) [south, west, north, east] = [Math.min(south, lat[stop]), Math.min(west, lon[stop]), Math.max(north, lat[stop]), Math.max(east, lon[stop])];
    const up = metres / M_PER_DEG;
    const aside = up / Math.cos((Math.min(89, Math.max(Math.abs(south), Math.abs(north)) + up) * Math.PI) / 180);
    return [south - up, west - aside, north + up, east + aside];
  };

  const least = new Float64Array(count).fill(Infinity); // from the station at hand to each other
  const reached = [];
  const reach = (station, metres) => {
    if (metres >= least[station]) return;
    if (least[station] === Infinity) reached.push(station);
    least[station] = metres;
  };
  const blocks = new Map();
  for (const station of fresh) {
    const [stop] = ofStation(station);
    const key = cellKey(Math.floor(lat[stop] / BLOCK), Math.floor(lon[stop] / BLOCK));
    if (!blocks.has(key)) blocks.set(key, []);
    blocks.get(key).push(station);
  }
  let done = 0;
  for (const block of blocks.values()) {
    // The network around the stations of the block, and all platforms on it.
    const own = block.flatMap((station) => [...ofStation(station)]);
    const network = footpaths?.around(around(own, longest + ON_FOOT_M)) ?? null;
    const near = [];
    const onNetwork = new Set(); // the stations with a footpath near one of their platforms
    if (network) {
      within(around(own, longest), (stop) => near.push(stop));
      network.stand(near.map((stop) => ({ lat: lat[stop], lon: lon[stop] })));
      near.forEach((stop, i) => network.isOn(i) && onNetwork.add(stationOf(stop)));
    }
    const numberOf = new Map(near.map((stop, i) => [stop, i]));
    const off = network ? near.filter((stop) => !onNetwork.has(stationOf(stop))) : [];
    for (const station of block) {
      const walksOn = onNetwork.has(station);
      if (walksOn) {
        network.walkFrom(Array.from(ofStation(station), (stop) => numberOf.get(stop)), longest);
        for (const j of network.reached) reach(stationOf(near[j]), network.best[j]);
      }
      // By the straight line: to all others from a station that has no footpath, to those that have none from one that has.
      for (const from of ofStation(station)) {
        const east = Math.cos((lat[from] * Math.PI) / 180);
        const byLine = (to) => {
          const other = stationOf(to);
          const north = (lat[to] - lat[from]) * M_PER_DEG;
          if (Math.abs(north) > longest || other === station) return;
          const metres = estimated(Math.hypot(north, (lon[to] - lon[from]) * east * M_PER_DEG));
          if (metres <= longest) reach(other, metres);
        };
        if (walksOn) off.forEach(byLine);
        else within(around([from], longest / 1.3), byLine);
      }
      for (const other of reached) {
        const metres = Math.round(least[other]);
        least[other] = Infinity;
        // (a walk between two stations that are both new comes up twice, once from each)
        if (other === station || (isFresh[other] && other < station)) continue;
        add(station, other, metres);
        add(other, station, metres);
      }
      reached.length = 0;
      if (++done % STEP === 0) onProgress(`${done} of ${fresh.length} stations done`);
    }
  }

  const walks = inOrder(found, count);
  if (kept && fresh.length) keep(kept.file, about, stations, keys, walks);
  return walks;
}

/** The walks as columns, those of each station nearest first. */
function inOrder({ from, to, metres }, count) {
  const start = new Int32Array(count + 1);
  for (let i = 0; i < from.length; i++) start[from.array[i] + 1]++;
  for (let i = 0; i < count; i++) start[i + 1] += start[i];
  const next = start.slice(0, count);
  // (the metres and the station as one number, which sorts by the metres first)
  const both = new Float64Array(from.length);
  for (let i = 0; i < from.length; i++) both[next[from.array[i]]++] = metres.array[i] * 2 ** 32 + to.array[i];
  const walks = { start, to: new Int32Array(both.length), metres: new Uint16Array(both.length) };
  for (let i = 0; i < count; i++) if (start[i + 1] - start[i] > 1) both.subarray(start[i], start[i + 1]).sort();
  for (let i = 0; i < both.length; i++) {
    walks.metres[i] = Math.floor(both[i] / 2 ** 32);
    walks.to[i] = both[i] % 2 ** 32;
  }
  return walks;
}

/**
 * Adds the walks that are kept in a file, between those of the stations that
 * have their platforms where one of the file has its own.
 * @returns the stations that have all their walks to each other from there
 */
function addKept(file, about, stations, keys, add) {
  let before;
  try {
    before = readDataset(file);
  } catch {
    return new Set();
  }
  if (before.about !== about) return new Set();
  const byKey = new Map(); // (two stations may have their platforms in the same places)
  keys.forEach((key, i) => (byKey.has(key) ? byKey.get(key).push(stations[i]) : byKey.set(key, [stations[i]])));
  const now = before.keys.map((key) => byKey.get(key) ?? []);
  const known = new Set();
  now.forEach((here, i) => {
    for (const station of here) {
      known.add(station);
      for (const other of here) if (other !== station) add(station, other, 0);
      for (let w = before.start[i]; w < before.start[i + 1]; w++) for (const other of now[before.to[w]]) add(station, other, before.metres[w]);
    }
  });
  return known;
}

/** Keeps walks in a file, of stations with their platforms in the same places those of one of them. */
function keep(file, about, stations, keys, walks) {
  const numberOf = new Map(); // key → its number in the file
  const number = new Int32Array(walks.start.length).fill(-1); // by station
  const kept = [];
  stations.forEach((station, i) => {
    if (numberOf.has(keys[i])) return;
    numberOf.set(keys[i], kept.length);
    number[station] = kept.length;
    kept.push(station);
  });
  const start = new Int32Array(kept.length + 1);
  const to = new Int32Array(walks.to.length);
  const metres = new Uint16Array(walks.to.length);
  let n = 0;
  kept.forEach((station, i) => {
    for (let w = walks.start[station]; w < walks.start[station + 1]; w++) {
      if (number[walks.to[w]] < 0) continue;
      to[n] = number[walks.to[w]];
      metres[n++] = walks.metres[w];
    }
    start[i + 1] = n;
  });
  writeDataset(file, { about, keys: [...numberOf.keys()], start, to: to.subarray(0, n), metres: metres.subarray(0, n) });
}

// How many ways are kept of those that were looked for last.
const WAYS_KEPT = 2000;
// How much longer than a walk the way for the map may be, in metres: it is
// from the platform where one gets off, the walk from the best one of its stop.
const FURTHER_M = 300;
const round5 = (degrees) => Math.round(degrees * 1e5) / 1e5;

/**
 * The ways of the walks for a map, looked for on the footpaths when somebody
 * opens a connection: those of all walks would be many times larger than the
 * walks themselves, and nearly none of them is ever looked at.
 */
export class WalkWays {
  /**
   * @param footpaths Footpaths
   * @param stops of the timetable, { lat, lon }
   */
  constructor(footpaths, { lat, lon }) {
    this.footpaths = footpaths;
    this.placeOf = (stop) => ({ lat: lat[stop], lon: lon[stop] });
    this.kept = new Map();
  }

  /**
   * The shortest way from one of some stops to one of others.
   * @param metres how long the walk between their stations is: the longer, the more footpaths have to be read
   * @returns [lat, lon, …] from the stop to the stop, or null where there is
   *   none on the footpaths, or these cannot be read: the walk is then drawn straight
   */
  way(from, to, metres) {
    const key = `${from.join(' ')} to ${to.join(' ')}`;
    let way = this.kept.get(key);
    if (way === undefined) {
      try {
        const found = this.footpaths.way(Array.from(from, this.placeOf), Array.from(to, this.placeOf), metres + FURTHER_M);
        way = found && found.points.map(round5);
      } catch {
        way = null;
      }
      if (this.kept.size >= WAYS_KEPT) this.kept.delete(this.kept.keys().next().value);
      this.kept.set(key, way);
    }
    return way;
  }
}
