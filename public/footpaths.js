// The shortest ways on foot on a network of footpaths (#449). The server finds
// with it how long the walks between stations are, and the way of one for the
// map (server/lib/footpaths.js); the page the walk from where the visitor is,
// a place that leaves the browser no more than anything they type
// (WalksFrom). Loaded by the page once it is needed.

const M_PER_DEG = 111_320;
// Points of a line are left out where it is no further than this from them, in metres.
export const SIMPLIFY_M = 1.5;
/** How far a place may be from the nearest footpath, in metres. */
export const ON_FOOT_M = 100;
// A place is on the others as well that are no more than this further away, as
// far as the lines may be off: which one is the nearest says nothing then, and
// two ways side by side may meet only far away.
const AS_NEAR_M = 2 * SIMPLIFY_M;

/** Numbers, each with a key, of which the one with the smallest key comes out first. */
export class MinHeap {
  constructor() {
    this.keys = new Float64Array(1 << 12);
    this.values = new Int32Array(1 << 12);
    this.size = 0;
  }

  push(key, value) {
    if (this.size === this.keys.length) {
      const keys = new Float64Array(this.size * 2);
      const values = new Int32Array(this.size * 2);
      keys.set(this.keys);
      values.set(this.values);
      this.keys = keys;
      this.values = values;
    }
    const { keys, values } = this;
    let i = this.size++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent] <= key) break;
      keys[i] = keys[parent];
      values[i] = values[parent];
      i = parent;
    }
    keys[i] = key;
    values[i] = value;
  }

  /** Removes the smallest entry; its key and value are left in topKey/topValue. */
  pop() {
    const { keys, values } = this;
    this.topKey = keys[0];
    this.topValue = values[0];
    const n = --this.size;
    const key = keys[n];
    const value = values[n];
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= n) break;
      if (child + 1 < n && keys[child + 1] < keys[child]) child++;
      if (keys[child] >= key) break;
      keys[i] = keys[child];
      values[i] = values[child];
      i = child;
    }
    keys[i] = key;
    values[i] = value;
  }
}

/**
 * Douglas-Peucker: drops points that deviate less than `tolerance` metres.
 * Of a path with speeds (Network.timed) it keeps every point where the speed
 * changes, and the speeds of the pieces between those it keeps, so that a
 * vehicle still changes its speed where it did (#264).
 */
export function simplify(path, tolerance) {
  const n = path.length / 2;
  if (n <= 2) return path;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const { speeds } = path;
  if (speeds) for (let i = 1; i < n - 1; i++) if (speeds[i] !== speeds[i - 1]) keep[i] = 1;
  const stack = [0, n - 1];
  while (stack.length) {
    const last = stack.pop();
    const first = stack.pop();
    const ax = path[2 * first];
    const ay = path[2 * first + 1];
    const dx = path[2 * last] - ax;
    const dy = path[2 * last + 1] - ay;
    const lengthSq = dx * dx + dy * dy;
    let worst = -1;
    let worstDistance = tolerance;
    for (let i = first + 1; i < last; i++) {
      const px = path[2 * i] - ax;
      const py = path[2 * i + 1] - ay;
      const t = lengthSq ? Math.min(1, Math.max(0, (px * dx + py * dy) / lengthSq)) : 0;
      const distance = Math.hypot(px - dx * t, py - dy * t);
      if (distance > worstDistance) {
        worst = i;
        worstDistance = distance;
      }
    }
    if (worst > 0) {
      keep[worst] = 1;
      stack.push(first, worst, worst, last);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(path[2 * i], path[2 * i + 1]);
  // (between two points that are kept the speed does not change: that of the piece from the first)
  if (speeds) out.speeds = speeds.filter((_, i) => keep[i] && i < n - 1);
  return out;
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

/** The side of the squares the page asks for footpaths by, in degrees: about a kilometre. */
export const SQUARE = 0.01;
/**
 * The square a stop is in, by its middle, [lat, lon]: what the page asks for
 * the footpaths around it by, which says neither where the visitor is nor
 * which stop is next to them.
 */
export const squareOf = ({ lat, lon }) => [lat, lon].map((degrees) => Math.round(degrees / SQUARE) / Math.round(1 / SQUARE) + 0); // (no -0)
/** How far one walks at the most, in metres, as the page asks for it: in steps, so that there are few answers. */
export const reachStep = (metres) => Math.min(3500, Math.max(500, Math.ceil((metres || 1000) / 500) * 500));

// The unit of the places a page is sent, in millionths of a degree: some metre.
const UNIT = 10;
/** A stop is told by where it is, to this many of those units. */
export const SAME_PLACE = 2;

/**
 * The footpaths around a place as api/footpaths answers with them, and the
 * walks on them from where the visitor is, for the page.
 */
export class FootpathsAround {
  /** @param answer { at, radius, nodes, links, steps, stops }, see docs/api.md */
  constructor({ at, radius, nodes, links: { from, to, points }, steps, stops }) {
    this.radius = radius;
    this.stops = stops;
    // On a plane in metres around the middle.
    const corner = at.map((degrees) => degrees * 1e6);
    const ky = M_PER_DEG * 1e-6;
    const kx = ky * Math.cos((at[0] * Math.PI) / 180);
    const [count, links] = [nodes.length / 2, from.length];
    const net = { corner, kx, ky, x: new Float64Array(count), y: new Float64Array(count), a: new Int32Array(links), b: new Int32Array(links), length: new Float64Array(links), pointStart: new Int32Array(links + 1), px: new Float64Array(steps.length / 2), py: new Float64Array(steps.length / 2), links };
    for (let i = 0, lat = 0, lon = 0; i < count; i++) {
      net.y[i] = (lat += nodes[2 * i]) * UNIT * ky;
      net.x[i] = (lon += nodes[2 * i + 1]) * UNIT * kx;
    }
    for (let e = 0, a = 0, p = 0; e < links; e++) {
      a += from[e];
      net.a[e] = a;
      net.b[e] = a + to[e];
      let [x, y] = [net.x[a], net.y[a]];
      for (let i = 0; i < points[e]; i++, p++) {
        net.py[p] = y + steps[2 * p] * UNIT * ky;
        net.px[p] = x + steps[2 * p + 1] * UNIT * kx;
        net.length[e] += Math.hypot(net.px[p] - x, net.py[p] - y);
        [x, y] = [net.px[p], net.py[p]];
      }
      net.length[e] += Math.hypot(net.x[net.b[e]] - x, net.y[net.b[e]] - y);
      net.pointStart[e + 1] = p;
    }
    this.network = new FootNetwork(net);
  }

  /** How far a place is from the edge of these footpaths, in metres: less than 0 outside of them. */
  inside(place) {
    const [lat, lon] = this.network.corner;
    return this.radius - this.apart(place, { lat: lat * 1e-6, lon: lon * 1e-6 });
  }

  /** How far two places are from each other as the crow flies, in metres. */
  apart(a, b) {
    const { kx, ky } = this.network;
    return Math.hypot((a.lon - b.lon) * 1e6 * kx, (a.lat - b.lat) * 1e6 * ky);
  }

  /** The platforms of the stop at a place, { lat, lon } each: that place alone where these footpaths came without the stop. */
  platformsAt({ lat, lon }) {
    const [north, east] = [lat, lon].map((degrees, i) => (degrees * 1e6 - this.network.corner[i]) / UNIT);
    // (the one that is nearest to it: another one may be a metre away)
    let [stop, least] = [null, SAME_PLACE];
    for (const places of this.stops) {
      const off = Math.max(Math.abs(places[0] - north), Math.abs(places[1] - east));
      if (off <= least && (off < least || !stop)) [stop, least] = [places, off];
    }
    // (one that is where its only platform is comes without, but beside another one)
    if (!stop) return [{ lat, lon }];
    return stop.flatMap((_, i) => (i < 2 || i % 2 ? [] : [{ lat: (stop[i] * UNIT + this.network.corner[0]) * 1e-6, lon: (stop[i + 1] * UNIT + this.network.corner[1]) * 1e-6 }]));
  }

  /**
   * The shortest ways on foot from one place to some stops.
   * @param from { lat, lon }
   * @param stops [{ lat, lon, whole }]: a platform, or a `whole` stop, of which the nearest platform counts
   * @param limit how long a way may be at the most, in metres
   * @returns for each stop { metres, path: [lat, lon, …] }; null where there is
   *   no way of that length; { least } where there is none on these footpaths,
   *   but may be one that leads around them, of so many metres at the least;
   *   undefined where they say nothing: beyond them, or without a footpath
   *   near the one or the other
   */
  walks(from, stops, limit) {
    const { network } = this;
    const start = this.inside(from);
    const platforms = stops.map((stop) => (stop.whole ? this.platformsAt(stop) : [stop]));
    network.stand([from, ...platforms.flat()]);
    if (start < 0 || !network.isOn(0)) return stops.map(() => undefined);
    network.walkFrom([0], limit);
    let i = 1;
    return platforms.map((places) => {
      let [best, least] = [-1, Infinity];
      for (const place of places) {
        const edge = this.inside(place);
        // (who leaves these footpaths goes to their edge, and comes back from there)
        if (edge >= 0 && network.isOn(i)) {
          least = Math.min(least, start + edge);
          if (network.best[i] < (best < 0 ? Infinity : network.best[best])) best = i;
        }
        i++;
      }
      if (best >= 0) return { metres: network.best[best], path: network.wayTo(best) };
      if (least === Infinity) return undefined;
      return least > limit ? null : { least };
    });
  }
}

// How long a page waits for footpaths before it goes on without them, in ms.
const WAITS_MS = 2000;
// How long after footpaths did not come they are asked for again, in ms.
const AGAIN_MS = 120_000;
// The footpaths around so many places are kept.
const AREAS = 4;
// As long as the visitor is this near to where they were, in metres, their walks are what they were.
const STEPS_M = 5;
// Between two footpaths that meet far away a place that is a few metres off is
// on the one or on the other, and the walks from it differ by any length. A
// walk that is this much longer or shorter than before, in metres, though they
// have hardly moved is taken for that, for as long as they can still be where
// they were: twice as far as their position may be off, and this far at the most.
const LEAP_M = 80;
const HELD_M = 50;

/**
 * The walks of a page from where its visitor is, on the footpaths it loads
 * around the stops next to them.
 */
export class WalksFrom {
  /**
   * @param ask loads what api/footpaths answers to a query
   * @param changed called when there are more footpaths than before
   * @param waits how long load waits at the most, in ms
   */
  constructor({ ask, changed, waits = WAITS_MS, clock = Date.now }) {
    Object.assign(this, { ask, changed, waits, clock });
    this.areas = []; // { query, around }, the last loaded first
    this.asked = new Map(); // query → { soon, failed: when }
    this.last = null;
  }

  /**
   * Loads the footpaths around a stop, unless those that are there go so many
   * metres around the place already.
   * @returns a promise that is kept once they are there, or are not waited for any longer
   */
  load(place, stop, metres) {
    if (this.areas.some(({ around }) => around.inside(place) >= metres)) return Promise.resolve();
    const query = String(new URLSearchParams({ at: squareOf(stop).join(','), reach: reachStep(metres) }));
    const before = this.asked.get(query);
    if (before && !(before.failed !== null && this.clock() - before.failed >= AGAIN_MS)) return before.soon;
    const asked = { soon: null, failed: null };
    this.asked.set(query, asked);
    const come = this.ask(query).then((answer) => {
      // (an instance without any: that stays so)
      if (!answer.nodes.length) return;
      this.areas.unshift({ query, around: new FootpathsAround(answer) });
      for (const gone of this.areas.splice(AREAS)) this.asked.delete(gone.query);
      this.last = null;
      this.changed();
    }).catch((err) => {
      console.warn('footpaths not loaded:', err);
      asked.failed = this.clock();
    });
    // (one deadline for all that wait for them, however late they ask)
    asked.soon = Promise.race([come, new Promise((done) => { setTimeout(done, this.waits); })]);
    return asked.soon;
  }

  /**
   * The walks from a place to some stops, found once for as long as it is
   * about the same place, the same stops and the same footpaths. As the place
   * trembles they stay those from where it was (LEAP_M).
   * @param place { lat, lon, accuracy }, how far it may be off in metres
   * @param stops [{ lat, lon, whole }], as walks of FootpathsAround takes them, and `limit`
   * @returns what says of each of those stops, by { lat, lon } and whether it is a whole one, what walks does of it; null where no footpaths are there for the place
   */
  to(place, stops, limit) {
    const key = ({ lat, lon }, whole = false) => `${lat} ${lon} ${Boolean(whole)}`;
    const which = [limit, ...stops.map((stop) => key(stop, stop.whole))].join();
    const { last } = this;
    const same = last?.which === which;
    const moved = last ? last.around.apart(last.place, place) : Infinity;
    const held = moved <= Math.max(STEPS_M, Math.min(2 * (place.accuracy ?? 0), HELD_M));
    if (same && (moved <= STEPS_M || (held && last.off && last.around.apart(last.off, place) <= STEPS_M))) return last.found;
    const [best] = this.areas.map(({ around }) => around).filter((around) => around.inside(place) >= 0).sort((a, b) => b.inside(place) - a.inside(place));
    if (!best) return null;
    const from = (spot) => {
      const walks = best.walks(spot, stops, limit);
      const by = new Map(stops.map((stop, i) => [key(stop, stop.whole), walks[i]]));
      return (stop, whole) => by.get(key(stop, whole));
    };
    const found = from(place);
    if (held && last.around === best) {
      const before = same ? last.found : from(last.place);
      const long = (walks, stop) => walks(stop, stop.whole)?.metres ?? Infinity;
      if (stops.some((stop) => Math.abs(long(found, stop) - long(before, stop)) > LEAP_M + 1.5 * moved)) {
        this.last = { which, place: last.place, around: best, found: before, off: place };
        return before;
      }
    }
    this.last = { which, place, around: best, found, off: null };
    return found;
  }
}
