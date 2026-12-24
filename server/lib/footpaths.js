// The footpaths of OpenStreetMap (#449): where one can walk, as a network that
// is kept beside those of the vehicles, and the shortest ways on it. The
// import finds with it how long the walks between stations are (walks.js), and
// the server the way of a walk for the map.
//
// It has every street and path of the area, of all of Germany 81 million
// points. So it is kept in small tiles, of which only those around a walk are
// read; and only where ways meet or end is there a node, between two of which
// a link has its length and the points it goes by.

import { FootNetwork, ON_FOOT_M, SIMPLIFY_M, simplify } from '../../public/footpaths.js';
import { ColumnFile } from './dataset.js';
import { mergeReadings } from './network.js';
import { giveBack } from './memory.js';
import { Marks, giveBackReading } from './osmpbf.js';
import { alongCurve } from './search-list.js';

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

// The side of the square around a place in which the nodes near it are put in order (Footpaths.within), in units of 1e-5 degrees.
const SIDE = 2 ** 16;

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
      // (no further than the row goes: near a pole that is all of it, and beyond its end is the next one)
      const [r0, c0, r1, c1] = [at(south - up), Math.max(at(west - aside), -7200), at(north + up), Math.min(at(east + aside), 7199)];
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
   * The footpaths around a place for a page to load (api/footpaths): all
   * that anybody within `radius` metres of it can be on (ON_FOOT_M), each link
   * with both its ends. Of a smaller circle where that would be more than
   * `most` nodes, but for those ends. In whole units of 1e-5 degrees, each number as what it is
   * more than the one before, in an order in which near ones follow each
   * other: that packs well.
   * @returns { radius, nodes, links: { from, to, points }, steps }, see
   *   docs/api.md, or null where no footpaths are kept
   */
  within({ lat, lon }, radius, most = Infinity) {
    const [up, aside] = [(radius + ON_FOOT_M) / M_PER_DEG, (radius + ON_FOOT_M) / (M_PER_DEG * Math.cos((lat * Math.PI) / 180))];
    const network = this.around([lat - up, lon - aside, lat + up, lon + aside]);
    if (!network) return null;
    const { corner, kx, ky, x, y, a, b, length, links, pointStart, px, py } = network;
    const [x0, y0] = [(lon * 1e6 - corner[1]) * kx, (lat * 1e6 - corner[0]) * ky];
    const apart = x.map((_, v) => Math.hypot(x[v] - x0, y[v] - y0));
    const inside = apart.filter((metres) => metres <= radius + ON_FOOT_M);
    if (inside.length > most) radius = Math.max(0, Math.floor(inside.sort()[most]) - 1 - ON_FOOT_M);

    const far = radius + ON_FOOT_M;
    /** Whether a link comes that near anywhere: one may go through with neither of its ends in there. */
    const passes = (e) => {
      let [ax, ay] = [x[a[e]] - x0, y[a[e]] - y0];
      for (let p = pointStart[e]; p <= pointStart[e + 1]; p++) {
        const [bx, by] = p < pointStart[e + 1] ? [px[p] - x0, py[p] - y0] : [x[b[e]] - x0, y[b[e]] - y0];
        const square = (bx - ax) ** 2 + (by - ay) ** 2;
        const share = square ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / square)) : 0;
        if (Math.hypot(ax + share * (bx - ax), ay + share * (by - ay)) <= far) return true;
        [ax, ay] = [bx, by];
      }
      return false;
    };
    const linked = new Uint8Array(x.length);
    const within = [];
    for (let e = 0; e < links; e++) {
      const near = Math.min(apart[a[e]], apart[b[e]]);
      if (near > far && (near - length[e] > far || !passes(e))) continue;
      within.push(e);
      linked[a[e]] = linked[b[e]] = 1;
    }
    const north = (metres) => Math.round((metres - y0) / (10 * ky));
    const east = (metres) => Math.round((metres - x0) / (10 * kx));
    // (the nodes along a curve through the square around the place: its number, and then theirs)
    const order = [];
    for (let v = 0; v < x.length; v++) if (linked[v]) order.push(alongCurve(east(x[v]) + SIDE / 2, north(y[v]) + SIDE / 2, SIDE) * 2 ** 20 + v);
    const number = new Int32Array(x.length);
    const nodes = [];
    let [n0, e0] = [0, 0];
    Float64Array.from(order).sort().forEach((key, i) => {
      const v = key % 2 ** 20;
      const [n, e] = [north(y[v]), east(x[v])];
      number[v] = i;
      nodes.push(n - n0, e - e0);
      [n0, e0] = [n, e];
    });
    const out = { from: [], to: [], points: [] };
    const steps = [];
    let before = 0;
    const byStart = Float64Array.from(within, (e, i) => Math.min(number[a[e]], number[b[e]]) * 2 ** 21 + i).sort();
    for (const key of byStart) {
      const e = within[key % 2 ** 21];
      const turned = number[a[e]] > number[b[e]];
      const [first, last] = turned ? [b[e], a[e]] : [a[e], b[e]];
      out.from.push(number[first] - before);
      out.to.push(number[last] - number[first]);
      before = number[first];
      const count = pointStart[e + 1] - pointStart[e];
      out.points.push(count);
      let [n, o] = [north(y[first]), east(x[first])];
      for (let i = 0; i < count; i++) {
        const p = turned ? pointStart[e + 1] - 1 - i : pointStart[e] + i;
        steps.push(north(py[p]) - n, east(px[p]) - o);
        [n, o] = [north(py[p]), east(px[p])];
      }
    }
    return { radius, nodes, links: out, steps };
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
