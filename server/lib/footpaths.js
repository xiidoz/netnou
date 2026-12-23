// The footpaths of OpenStreetMap (#449): where one can walk, as a network that
// is kept beside those of the vehicles, and the shortest ways on it. The
// import finds with it how long the walks between stations are (walks.js), and
// the server the way of a walk for the map.
//
// It has every street and path of the area, of all of Germany 100 million
// points. So it is kept in small tiles, of which only those around a walk are
// read; and only where ways meet or end is there a node, between two of which
// a link has its length and the points it goes by.

import { ColumnFile } from './dataset.js';
import { MinHeap, mergeReadings, simplify } from './network.js';
import { giveBack } from './memory.js';
import { Marks, giveBackReading } from './osmpbf.js';

// Bump when footWay or anything in the file changes: the extracts are then
// read again, and all walks found anew.
export const FOOTPATHS_VERSION = 1;
/** What they are kept in, in the data directory. */
export const FOOTPATHS_FILE = 'osm-footpaths.bin';

/** What of an extract footWay looks at (readPbfWays). */
export const FOOT_KEYS = ['highway', 'railway', 'public_transport'];

// The kinds of ways one walks on, with their links.
const FOOT = new Set([
  'footway', 'path', 'pedestrian', 'steps', 'corridor', 'elevator', 'platform', 'bridleway', 'cycleway', 'track',
  'living_street', 'residential', 'service', 'unclassified', 'road', 'tertiary', 'secondary', 'primary', 'trunk',
]);
const MAY = ['yes', 'designated', 'permissive', 'official', 'destination', 'customers'];
const MAY_NOT = ['no', 'private', 'military', 'emergency'];
const FOOTPATH = { kind: 'foot' };

/**
 * Whether one can walk on a way of OpenStreetMap: as its tags say, else by its
 * kind. On a cycleway only where it says so or has a part for those on foot,
 * and on a trunk road only with a pavement. A street whose pavement one has to
 * use (foot=use_sidepath), a way of its own beside it, counts as well: the way
 * is as long, and such a pavement often ends where no other way begins. For
 * readPbfWays: one kind for all that one can, null for the others.
 */
export function footWay(tags) {
  const may = MAY.includes(tags.foot);
  if (MAY_NOT.includes(tags.foot) || (!may && MAY_NOT.includes(tags.access))) return null;
  if (tags.railway === 'platform' || tags.public_transport === 'platform') return FOOTPATH;
  const highway = tags.highway?.replace(/_link$/, '');
  if (!FOOT.has(highway)) return null;
  if (may) return FOOTPATH;
  if (tags.motorroad === 'yes') return null;
  const pavement = tags.sidewalk !== undefined && tags.sidewalk !== 'no' && tags.sidewalk !== 'none';
  if (highway === 'cycleway' && tags.segregated === undefined && !pavement) return null;
  if (highway === 'trunk' && !pavement) return null;
  return FOOTPATH;
}

const M_PER_DEG = 111_320;
// A tile is a square of this many units of 1e-6 degrees, some 2.8 km from
// north to south and 1.8 km from west to east in Germany: a place in it is
// counted in those units, some 10 cm, from its south-west corner.
const TILE = 25_000;
const tileKey = (row, col) => (row + 3600) * 14_400 + col + 7200;
// Points between two nodes are left out where the line is no further than this from them, in metres.
const SIMPLIFY_M = 1.5;
// A link is cut where it gets longer than this, in metres: so a step from one
// of its points to the next fits into 16 bits each way, as far north as 74°.
const LINK_M = 1000;
// A part of the network that hangs together with no other counts from this many
// points on: a platform that is mapped apart from the paths around it would
// otherwise be the nearest footpath, and lead nowhere.
const LEAST = 100;

/**
 * The network of what readPbfWays read of the extracts (footWay), in the form
 * Footpaths reads, tile by tile. The readings are used up: they are as large
 * as the network.
 * @returns { tiles, nodeStart, linkStart, stepStart, lat, lon, a, b, length,
 *   points, steps }: tile t has the key tiles[t], the nodes nodeStart[t] to
 *   nodeStart[t + 1] - 1, and the links and their points likewise. A node is
 *   lat, lon from the corner of its tile (TILE); a link is in the tile of
 *   node a, joins it to node b, is `length` decimetres long and goes by
 *   `points` points, each a step from the one before, the first from node a.
 */
export function buildFootpaths(readings, { least = LEAST } = {}) {
  const { places, numbers, counts } = mergeReadings(readings);
  const { lat, lon } = places;
  // (the ids, where there are any, are of no more use, and as large as the places)
  for (const { ways, places: own } of readings) giveBack(ways.id, ways.kind, own.id);
  giveBack(places.id);

  // Hands the nodes of every way to `take`, cut where one was not kept: a run
  // of them in `run`, with a number k from which on the numbers are its own,
  // one for each, the same every time.
  const run = [];
  const eachRun = (take) => {
    let offset = 0;
    readings.forEach(({ ways, nodes }, r) => {
      const count = ways.start.length - 1;
      for (let w = 0; w < count; w++) {
        if (counts[r] && !counts[r][w]) continue;
        run.length = 0;
        for (let k = ways.start[w]; k <= ways.start[w + 1]; k++) {
          const own = k < ways.start[w + 1] ? nodes[k] : -1;
          const place = own < 0 || !numbers[r] ? own : numbers[r][own];
          if (place >= 0) {
            if (place !== run.at(-1)) run.push(place);
            continue;
          }
          if (run.length > 1) take(offset + k - run.length);
          run.length = 0;
        }
      }
      offset += nodes.length;
    });
  };
  // (metres from one place to another: a degree of longitude is the shorter the further north)
  const apart = (p, q) => Math.hypot((lon[p] - lon[q]) * Math.cos(((lat[p] + lat[q]) / 2e7) * (Math.PI / 180)), lat[p] - lat[q]) * 1e-7 * M_PER_DEG;

  // The nodes: where a way ends, or two meet; and on a long way every LINK_M.
  const met = new Marks(lat.length);
  const nodes = new Marks(lat.length);
  eachRun(() => {
    for (let i = 0; i < run.length; i++) {
      if (i === 0 || i === run.length - 1 || met.has(run[i])) nodes.set(run[i]);
      met.set(run[i]);
    }
  });
  giveBack(met.bits);
  eachRun(() => {
    for (let i = 1, length = 0; i < run.length; i++) {
      length += apart(run[i - 1], run[i]);
      if (length > LINK_M) nodes.set(run[i]);
      if (nodes.has(run[i])) length = 0;
    }
  });
  const nodeCount = nodes.count();

  // The parts that hang together, and how many points each has.
  const part = new Int32Array(nodeCount);
  for (let i = 0; i < nodeCount; i++) part[i] = i;
  const partOf = (i) => {
    while (part[i] !== i) i = part[i] = part[part[i]];
    return i;
  };
  const size = new Int32Array(nodeCount).fill(1);
  /** Hands every link to `take`: its nodes, and where its first and last point are in `run`. */
  const eachLink = (take) => eachRun((k) => {
    for (let i = 1, first = 0; i < run.length; i++) {
      if (!nodes.has(run[i])) continue;
      take(nodes.rank(run[first]), nodes.rank(run[i]), first, i, k);
      first = i;
    }
  });
  eachLink((a, b, first, last) => {
    let [p, q] = [partOf(a), partOf(b)];
    if (p !== q) {
      if (size[p] > size[q]) [p, q] = [q, p];
      part[p] = q;
      size[q] += size[p];
    }
    size[q] += last - first - 1;
  });
  const counted = (i) => size[partOf(i)] >= least;

  // The nodes that count in the order of their tiles.
  const unit = (value) => Math.round(value / 10);
  const tileAt = (place) => tileKey(Math.floor(unit(lat[place]) / TILE), Math.floor(unit(lon[place]) / TILE));
  const eachNode = (take) => {
    for (let place = 0, i = 0; place < lat.length; place++) if (nodes.has(place)) take(i++, place);
  };
  const inTile = new Map();
  eachNode((i, place) => {
    if (counted(i)) inTile.set(tileAt(place), (inTile.get(tileAt(place)) ?? 0) + 1);
  });
  const tiles = Int32Array.from(inTile.keys()).sort();
  const nodeStart = new Int32Array(tiles.length + 1);
  tiles.forEach((key, t) => {
    nodeStart[t + 1] = nodeStart[t] + inTile.get(key);
    inTile.set(key, t);
  });
  const next = nodeStart.slice(0, tiles.length);
  const numberOf = new Int32Array(nodeCount).fill(-1);
  const out = { lat: new Uint16Array(nodeStart[tiles.length]), lon: new Uint16Array(nodeStart[tiles.length]) };
  const tileOf = new Int32Array(nodeCount); // of a node that counts
  eachNode((i, place) => {
    if (!counted(i)) return;
    const t = (tileOf[i] = inTile.get(tileAt(place)));
    const number = (numberOf[i] = next[t]++);
    out.lat[number] = unit(lat[place]) - Math.floor(unit(lat[place]) / TILE) * TILE;
    out.lon[number] = unit(lon[place]) - Math.floor(unit(lon[place]) / TILE) * TILE;
  });

  giveBack(part, size); // (which nodes count, their numbers say from here on)

  // How many links and points each tile has, and which points a link goes by.
  const linkStart = new Int32Array(tiles.length + 1);
  const stepStart = new Int32Array(tiles.length + 1);
  const goesBy = new Marks(readings.reduce((sum, reading) => sum + reading.nodes.length, 0));
  eachLink((a, b, first, last, k) => {
    if (numberOf[a] < 0) return;
    linkStart[tileOf[a] + 1]++;
    if (last - first < 2) return;
    const east = Math.cos((lat[run[first]] / 1e7) * (Math.PI / 180)) * 1e-7 * M_PER_DEG;
    const line = [];
    for (let i = first; i <= last; i++) line.push((lon[run[i]] - lon[run[first]]) * east, (lat[run[i]] - lat[run[first]]) * 1e-7 * M_PER_DEG);
    // (which points stay: simplify gives them in their order, as they are)
    const rest = simplify(line, SIMPLIFY_M);
    for (let i = 1, j = 1; i < last - first && j < rest.length / 2 - 1; i++) {
      if (line[2 * i] !== rest[2 * j] || line[2 * i + 1] !== rest[2 * j + 1]) continue;
      j++;
      goesBy.set(k + first + i);
      stepStart[tileOf[a] + 1]++;
    }
  });
  for (let t = 0; t < tiles.length; t++) {
    linkStart[t + 1] += linkStart[t];
    stepStart[t + 1] += stepStart[t];
  }

  const links = linkStart[tiles.length];
  Object.assign(out, { a: new Int32Array(links), b: new Int32Array(links), length: new Uint16Array(links), points: new Uint16Array(links), steps: new Int16Array(2 * stepStart[tiles.length]) });
  const nextLink = linkStart.slice(0, tiles.length);
  const nextStep = stepStart.slice(0, tiles.length);
  eachLink((a, b, first, last, k) => {
    if (numberOf[a] < 0) return;
    const t = tileOf[a];
    const e = nextLink[t]++;
    let length = 0;
    let [y, x] = [unit(lat[run[first]]), unit(lon[run[first]])];
    for (let i = first + 1; i <= last; i++) {
      length += apart(run[i - 1], run[i]);
      if (i === last || !goesBy.has(k + i)) continue;
      const [north, east] = [unit(lat[run[i]]), unit(lon[run[i]])];
      const at = nextStep[t]++;
      out.steps[2 * at] = north - y;
      out.steps[2 * at + 1] = east - x;
      [y, x] = [north, east];
      out.points[e]++;
    }
    out.a[e] = numberOf[a];
    out.b[e] = numberOf[b];
    // (at most 6.5 km, which is further than anybody walks here: the last step of a link may be of any length)
    out.length[e] = Math.min(65_535, Math.round(length * 10));
  });
  giveBack(numberOf, tileOf, nodes.bits, goesBy.bits, lat, lon, ...numbers);
  readings.forEach(giveBackReading);
  return { tiles, nodeStart, linkStart, stepStart, ...out };
}

/** Where a number is among numbers in order, or would be. */
function placeAmong(numbers, number) {
  let low = 0;
  for (let high = numbers.length; low < high;) {
    const middle = (low + high) >> 1;
    if (numbers[middle] < number) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** How far a place may be from the nearest footpath, in metres. */
export const ON_FOOT_M = 100;
// A place is on the others as well that are no more than this further away, as
// far as the lines may be off: which one is the nearest says nothing then, and
// two ways side by side may meet only far away.
const AS_NEAR_M = 2 * SIMPLIFY_M;

/** The footpaths as they are kept in a file (buildFootpaths), of which the tiles that are wanted are read each time. */
export class Footpaths {
  constructor(file) {
    this.file = file;
    this.index = null;
  }

  /**
   * The network around a rectangle, [south, west, north, east] in degrees:
   * that of all tiles within the length of a link of it, so that every link
   * that crosses it is there with both its ends. Null where no footpaths are
   * kept.
   */
  around([south, west, north, east]) {
    let file;
    try {
      file = new ColumnFile(this.file);
    } catch {
      return null;
    }
    try {
      const { data } = file;
      // (the file may be a new one since the last time: an import replaces it when it has read OpenStreetMap again)
      if (this.index?.fetchedAt !== data.fetchedAt) {
        this.index = { fetchedAt: data.fetchedAt, tiles: file.read(data.tiles), nodeStart: file.read(data.nodeStart), linkStart: file.read(data.linkStart), stepStart: file.read(data.stepStart) };
      }
      const { tiles, nodeStart, linkStart, stepStart } = this.index;
      const at = (degrees) => Math.floor(Math.round(degrees * 1e6) / TILE);
      const up = LINK_M / M_PER_DEG;
      const aside = up / Math.cos((Math.max(Math.abs(south), Math.abs(north)) * Math.PI) / 180);
      const [r0, c0, r1, c1] = [at(south - up), at(west - aside), at(north + up), at(east + aside)];
      // The tiles of a row lie one after the other in the file.
      const rows = [];
      let [nodes, links, steps] = [0, 0, 0];
      for (let r = r0; r <= r1; r++) {
        const [t0, t1] = [placeAmong(tiles, tileKey(r, c0)), placeAmong(tiles, tileKey(r, c1) + 1)];
        if (t0 === t1) continue;
        rows.push({ t0, t1, from: nodeStart[t0], to: nodeStart[t1], first: nodes });
        nodes += nodeStart[t1] - nodeStart[t0];
        links += linkStart[t1] - linkStart[t0];
        steps += stepStart[t1] - stepStart[t0];
      }
      // On a plane in metres from the south-west corner of the tiles, right in the middle of them.
      const corner = [r0 * TILE, c0 * TILE];
      const ky = M_PER_DEG * 1e-6;
      const kx = ky * Math.cos((((south + north) / 2) * Math.PI) / 180);
      const net = { corner, kx, ky, x: new Float64Array(nodes), y: new Float64Array(nodes), a: new Int32Array(links), b: new Int32Array(links), length: new Float64Array(links), pointStart: new Int32Array(links + 1), px: new Float64Array(steps), py: new Float64Array(steps) };
      /** The number of a node here by the one it has in the file, or -1 for one in none of these tiles. */
      const here = (row, node) => {
        if (node >= row.from && node < row.to) return row.first + node - row.from;
        const other = rows.find(({ from, to }) => node >= from && node < to);
        return other ? other.first + node - other.from : -1;
      };
      let [e, p] = [0, 0];
      for (const row of rows) {
        const { t0, t1, from, to, first } = row;
        const [lat, lon] = [file.read(data.lat, from, to), file.read(data.lon, from, to)];
        for (let t = t0; t < t1; t++) {
          const [r, c] = [Math.floor(tiles[t] / 14_400) - 3600, (tiles[t] % 14_400) - 7200];
          for (let n = nodeStart[t]; n < nodeStart[t + 1]; n++) {
            net.y[first + n - from] = (r * TILE + lat[n - from] - corner[0]) * ky;
            net.x[first + n - from] = (c * TILE + lon[n - from] - corner[1]) * kx;
          }
        }
        const [l0, l1] = [linkStart[t0], linkStart[t1]];
        const [a, b, length, points] = [data.a, data.b, data.length, data.points].map((column) => file.read(column, l0, l1));
        const step = file.read(data.steps, 2 * stepStart[t0], 2 * stepStart[t1]);
        for (let l = 0, k = 0; l < a.length; k += points[l++]) {
          const [na, nb] = [here(row, a[l]), here(row, b[l])];
          if (nb < 0) continue;
          let [y, x] = [net.y[na], net.x[na]];
          for (let i = k; i < k + points[l]; i++, p++) {
            net.py[p] = y += step[2 * i] * ky;
            net.px[p] = x += step[2 * i + 1] * kx;
          }
          net.a[e] = na;
          net.b[e] = nb;
          net.length[e] = length[l] / 10;
          net.pointStart[++e] = p;
        }
      }
      return new FootNetwork({ ...net, links: e });
    } finally {
      file.close();
    }
  }

  /**
   * The shortest way on foot from one of some places to one of others,
   * { lat, lon } each, no longer than `limit` metres.
   * @returns { metres, points: [lat, lon, …] in degrees } or null where there is none
   */
  way(from, to, limit) {
    // Of places far from each other those count that are no further than that from one of the others.
    let nearest = Infinity;
    const isNear = (p, others) => {
      const apart = Math.min(...others.map((q) => Math.hypot((p.lon - q.lon) * Math.cos((p.lat * Math.PI) / 180), p.lat - q.lat) * M_PER_DEG));
      nearest = Math.min(nearest, apart);
      return apart <= limit;
    };
    from = from.filter((p) => isNear(p, to));
    to = to.filter((q) => isNear(q, from));
    if (!from.length || !to.length) return null;
    const places = [...from, ...to];
    // (a way of that length between two places as far apart goes no further aside than this)
    const aside = Math.sqrt(limit ** 2 - nearest ** 2) / 2 + ON_FOOT_M;
    const [lats, lons] = [places.map(({ lat }) => lat), places.map(({ lon }) => lon)];
    const [south, north] = [Math.min(...lats) - aside / M_PER_DEG, Math.max(...lats) + aside / M_PER_DEG];
    const east = aside / (M_PER_DEG * Math.cos((north * Math.PI) / 180));
    const network = this.around([south, Math.min(...lons) - east, north, Math.max(...lons) + east]);
    if (!network) return null;
    network.stand(places);
    network.walkFrom(from.map((_, i) => i), limit);
    let best = -1;
    for (let i = from.length; i < places.length; i++) if (network.best[i] < (best < 0 ? Infinity : network.best[best])) best = i;
    return best < 0 ? null : { metres: network.best[best], points: network.wayTo(best) };
  }
}

// How a place was got to, where not by a node (walkFrom): along the link it is on, or straight.
const ALONG = 1;
const STRAIGHT = 2;

/** A network of footpaths on a plane, the places that stand on it and the shortest ways between them. */
export class FootNetwork {
  constructor({ corner, kx, ky, x, y, a, b, length, pointStart, px, py, links }) {
    Object.assign(this, { corner, kx, ky, x, y, a, b, length, pointStart, px, py, links });
    // The links at each node.
    const start = new Int32Array(x.length + 1);
    for (let e = 0; e < links; e++) {
      start[a[e] + 1]++;
      start[b[e] + 1]++;
    }
    for (let v = 0; v < x.length; v++) start[v + 1] += start[v];
    const next = start.slice(0, x.length);
    const at = new Int32Array(2 * links);
    for (let e = 0; e < links; e++) {
      at[next[a[e]]++] = e;
      at[next[b[e]]++] = e;
    }
    this.linkStart = start;
    this.linkAt = at;
    this.dist = new Float64Array(x.length).fill(Infinity);
    this.by = new Int32Array(x.length); // the link a node was got to by, or -1 - i from place i
    this.touched = [];
    this.heap = new MinHeap();
  }

  /** How many points a link has with its two nodes, and where point i of them is. */
  pointsOn(e) {
    return this.pointStart[e + 1] - this.pointStart[e] + 2;
  }

  point(e, i) {
    if (i === 0) return [this.x[this.a[e]], this.y[this.a[e]]];
    const p = this.pointStart[e] + i - 1;
    return p === this.pointStart[e + 1] ? [this.x[this.b[e]], this.y[this.b[e]]] : [this.px[p], this.py[p]];
  }

  /**
   * Puts places, { lat, lon } each, on the network, for walkFrom: each on the
   * footpath nearest to it, if there is one within ON_FOOT_M, and on those
   * about as near (AS_NEAR_M). Place i gets on at the spots spotStart[i] to
   * spotStart[i + 1] - 1: spot s is on link[s], off[s] metres from place
   * placeOf[s] and along[s] metres from node a of the link, after point
   * piece[s] of it, at footX[s], footY[s].
   */
  stand(places) {
    const count = places.length;
    const { corner, kx, ky, a, b, length, links } = this;
    this.placeX = Float64Array.from(places, ({ lon }) => (lon * 1e6 - corner[1]) * kx);
    this.placeY = Float64Array.from(places, ({ lat }) => (lat * 1e6 - corner[0]) * ky);
    const cell = (x, y) => Math.floor(x / ON_FOOT_M) * 1e6 + Math.floor(y / ON_FOOT_M);
    // The pieces of the links in the squares around the places, and the places in theirs.
    const around = new Map();
    this.inCell = new Map();
    this.cellsBy = (i) => {
      const cells = [];
      for (let dx = -ON_FOOT_M; dx <= ON_FOOT_M; dx += ON_FOOT_M) for (let dy = -ON_FOOT_M; dy <= ON_FOOT_M; dy += ON_FOOT_M) cells.push(cell(this.placeX[i] + dx, this.placeY[i] + dy));
      return cells;
    };
    for (let i = 0; i < count; i++) {
      for (const key of this.cellsBy(i)) if (!around.has(key)) around.set(key, []);
      const own = cell(this.placeX[i], this.placeY[i]);
      if (!this.inCell.has(own)) this.inCell.set(own, []);
      this.inCell.get(own).push(i);
    }
    for (let e = 0; e < links; e++) {
      let [x0, y0] = this.point(e, 0);
      for (let i = 1; i < this.pointsOn(e); i++) {
        const [x1, y1] = this.point(e, i);
        for (let cx = Math.floor(Math.min(x0, x1) / ON_FOOT_M); cx <= Math.floor(Math.max(x0, x1) / ON_FOOT_M); cx++) {
          for (let cy = Math.floor(Math.min(y0, y1) / ON_FOOT_M); cy <= Math.floor(Math.max(y0, y1) / ON_FOOT_M); cy++) around.get(cx * 1e6 + cy)?.push(e, i - 1);
        }
        [x0, y0] = [x1, y1];
      }
    }
    const spots = [];
    this.spotStart = new Int32Array(count + 1);
    this.nearest = new Float64Array(count).fill(Infinity); // how far a place is from the nearest footpath
    for (let i = 0; i < count; i++) {
      const [x, y] = [this.placeX[i], this.placeY[i]];
      const near = [];
      for (const key of this.cellsBy(i)) {
        const pieces = around.get(key);
        for (let k = 0; k < pieces.length; k += 2) {
          const [ax, ay] = this.point(pieces[k], pieces[k + 1]);
          const [bx, by] = this.point(pieces[k], pieces[k + 1] + 1);
          const square = (bx - ax) ** 2 + (by - ay) ** 2;
          const share = square ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / square)) : 0;
          const [fx, fy] = [ax + share * (bx - ax), ay + share * (by - ay)];
          const off = Math.hypot(fx - x, fy - y);
          if (off > ON_FOOT_M || off > this.nearest[i] + AS_NEAR_M) continue;
          this.nearest[i] = Math.min(this.nearest[i], off);
          near.push({ i, e: pieces[k], piece: pieces[k + 1], off, x: fx, y: fy });
        }
      }
      const from = spots.length;
      for (const spot of near) {
        if (spot.off > this.nearest[i] + AS_NEAR_M) continue;
        // (a piece in two of the squares, or two pieces of a link where they meet)
        let known = false;
        for (let s = from; s < spots.length; s++) known ||= spots[s].e === spot.e && spots[s].x === spot.x && spots[s].y === spot.y;
        if (!known) spots.push(spot);
      }
      this.spotStart[i + 1] = spots.length;
    }
    this.placeOf = Int32Array.from(spots, ({ i }) => i);
    this.link = Int32Array.from(spots, ({ e }) => e);
    this.piece = Int32Array.from(spots, ({ piece }) => piece);
    this.off = Float64Array.from(spots, ({ off }) => off);
    this.footX = Float64Array.from(spots, ({ x }) => x);
    this.footY = Float64Array.from(spots, ({ y }) => y);
    this.along = new Float64Array(spots.length);
    // How far along its link each is: its share of the line of it, of which points were left out, of its length.
    for (let s = 0; s < spots.length; s++) {
      const e = this.link[s];
      let [whole, before] = [0, 0];
      let [x0, y0] = this.point(e, 0);
      for (let k = 1; k < this.pointsOn(e); k++) {
        const [x1, y1] = this.point(e, k);
        if (k - 1 === this.piece[s]) before = whole + Math.hypot(this.footX[s] - x0, this.footY[s] - y0);
        whole += Math.hypot(x1 - x0, y1 - y0);
        [x0, y0] = [x1, y1];
      }
      this.along[s] = whole ? (length[e] * before) / whole : 0;
    }
    // The spots at each node: those on a link that begins or ends there.
    this.first = new Int32Array(this.x.length).fill(-1);
    this.after = new Int32Array(2 * spots.length);
    for (let s = 0; s < spots.length; s++) {
      [a, b].forEach((ends, k) => {
        const v = ends[this.link[s]];
        this.after[2 * s + k] = this.first[v];
        this.first[v] = 2 * s + k;
      });
    }
    this.best = new Float64Array(count).fill(Infinity);
    this.via = new Int32Array(count); // the node a place was got to from; or -(3 * s + ALONG) from spot s, -(3 * i + STRAIGHT) from place i
    this.offAt = new Int32Array(count); // the spot one gets off at, where not straight
    this.reached = [];
  }

  /** Whether place i has a footpath near it. */
  isOn(i) {
    return this.spotStart[i + 1] > this.spotStart[i];
  }

  /**
   * The shortest ways from any of some places, by their numbers, to all
   * others within `limit` metres: `reached` are the numbers of those, and
   * best[j] is how long the way to place j is (Infinity for the others).
   */
  walkFrom(sources, limit) {
    const { a, b, length, dist, by, touched, heap, best, via, offAt, reached, spotStart, placeOf, link, off, along, nearest, first, after, linkStart, linkAt } = this;
    for (const v of touched) dist[v] = Infinity;
    for (const j of reached) best[j] = Infinity;
    touched.length = reached.length = 0;
    const relax = (v, metres, how) => {
      if (metres > limit || metres >= dist[v]) return;
      if (dist[v] === Infinity) touched.push(v);
      dist[v] = metres;
      by[v] = how;
      heap.push(metres, v);
    };
    const reach = (j, metres, how, spot) => {
      if (metres > limit || metres >= best[j]) return;
      if (best[j] === Infinity) reached.push(j);
      best[j] = metres;
      via[j] = how;
      offAt[j] = spot;
    };
    for (const i of sources) {
      if (!this.isOn(i)) continue;
      for (let s = spotStart[i]; s < spotStart[i + 1]; s++) {
        const e = link[s];
        relax(a[e], off[s] + along[s], -1 - s);
        relax(b[e], off[s] + length[e] - along[s], -1 - s);
        for (let k = first[a[e]]; k >= 0; k = after[k]) {
          const q = k >> 1;
          if (link[q] === e) reach(placeOf[q], off[s] + Math.abs(along[s] - along[q]) + off[q], -(3 * s + ALONG), q);
        }
      }
      // (no footpath is mapped around a place as far as the nearest one: what lies closer is walked to straight)
      for (const key of this.cellsBy(i)) {
        for (const j of this.inCell.get(key) ?? []) {
          const straight = Math.hypot(this.placeX[i] - this.placeX[j], this.placeY[i] - this.placeY[j]);
          if (this.isOn(j) && straight <= Math.max(nearest[i], nearest[j])) reach(j, straight, -(3 * i + STRAIGHT), -1);
        }
      }
    }
    while (heap.size) {
      heap.pop();
      const v = heap.topValue;
      const metres = heap.topKey;
      if (metres > dist[v]) continue;
      for (let k = first[v]; k >= 0; k = after[k]) {
        const q = k >> 1;
        reach(placeOf[q], metres + (k & 1 ? length[link[q]] - along[q] : along[q]) + off[q], v, q);
      }
      for (let k = linkStart[v]; k < linkStart[v + 1]; k++) {
        const e = linkAt[k];
        relax(a[e] === v ? b[e] : a[e], metres + length[e], e);
      }
    }
  }

  /** The way to place j that walkFrom found, from the place it begins at: [lat, lon, …] in degrees. */
  wayTo(j) {
    const { a, b, by, via, offAt, placeOf, link, piece, along, length, corner, kx, ky } = this;
    // (put together from its end)
    const line = [];
    const go = (x, y) => {
      if (line.at(-2) !== x || line.at(-1) !== y) line.push(x, y);
    };
    /** From spot s on its link to node v. */
    const onLink = (s, v) => {
      const e = link[s];
      const points = [[this.footX[s], this.footY[s]]];
      const toA = a[e] === v && (b[e] !== v || along[s] <= length[e] / 2);
      if (toA) for (let k = piece[s]; k >= 0; k--) points.push(this.point(e, k));
      else for (let k = piece[s] + 1; k < this.pointsOn(e); k++) points.push(this.point(e, k));
      return points;
    };
    go(this.placeX[j], this.placeY[j]);
    const end = offAt[j];
    let from;
    if (via[j] < 0) {
      from = Math.floor(-via[j] / 3);
      if (-via[j] % 3 === ALONG) {
        const [p, q] = [piece[end], piece[from]];
        go(this.footX[end], this.footY[end]);
        if (p < q) for (let k = p + 1; k <= q; k++) go(...this.point(link[end], k));
        else for (let k = p; k > q; k--) go(...this.point(link[end], k));
        go(this.footX[from], this.footY[from]);
        from = placeOf[from];
      }
    } else {
      let v = via[j];
      for (const point of onLink(end, v)) go(...point);
      while (by[v] >= 0) {
        const e = by[v];
        const count = this.pointsOn(e);
        const forwards = a[e] === v;
        for (let k = 0; k < count; k++) go(...this.point(e, forwards ? k : count - 1 - k));
        v = forwards ? b[e] : a[e];
      }
      const begin = -1 - by[v];
      for (const point of onLink(begin, v).reverse()) go(...point);
      from = placeOf[begin];
    }
    go(this.placeX[from], this.placeY[from]);
    const points = [];
    const way = simplify(line, SIMPLIFY_M);
    for (let i = way.length - 2; i >= 0; i -= 2) points.push((way[i + 1] / ky + corner[0]) * 1e-6, (way[i] / kx + corner[1]) * 1e-6);
    return points;
  }
}
