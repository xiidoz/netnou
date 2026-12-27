// The ways of several connections on the map (#438). Those of a list often
// take the same tracks, or the same street: drawn on each other, only the
// last kind of transport would be seen. So where kinds share their way they
// lie side by side, a strand for each, and part where their ways part. Without
// the page around it, so that it can be tested as it is
// (test/strands.test.js).

/** How far apart two strands lie, in pixels of the page: as wide as one, and a gap. */
const APART_PX = 5;
// Two kinds share their way where the one runs no further than this beside
// the other, in metres, and in the same direction, or the opposite one, but
// for SHARED_TURN. Side by side takes them off their tracks by as much, which
// is only as long as those are too close to each other on the screen to be
// told apart (OWN_PX): the lanes of a street nearly always, tracks that far
// apart with all of a region in view.
const SHARED_M = 250;
const SHARED_TURN = Math.cos(Math.PI / 6);
// Where they part for no more than GAP_M, as round a block, they stay side by
// side; what they share for less than SHORT_M, as at a crossing, is nothing.
// At the first and the last stop of a way they do so from the stop on, where
// that is no further than END_M from where they meet.
const GAP_M = 400;
const SHORT_M = 250;
const END_M = 150;
// A strand goes to its place over this length of its way, and back.
const EASE_M = 300;
// Where the tracks are that many pixels apart themselves each strand is on its
// own: from the first number on it goes there, at the second it is there.
const OWN_PX = [5, 15];
// The points a way is looked at by are no further apart than this, in metres.
const STEP_M = 60;
const CELL_M = SHARED_M;
// Whether others are beside a way is looked at about this often along it, in
// metres; what is between is as before and after it.
const LOOK_M = 100;
// Beside others, the points of a strand are no closer to each other than this,
// in pixels: the way of closer ones is too rough to be beside it.
const ROUGH_PX = 6;

const EQUATOR_M = 40_075_016.686;
const RAD = Math.PI / 180;

/** 1 up to the first number of OWN_PX, 0 from the second on. */
function together(px) {
  const t = (OWN_PX[1] - px) / (OWN_PX[1] - OWN_PX[0]);
  return t >= 1 ? 1 : t <= 0 ? 0 : t * t * (3 - 2 * t);
}

/** A way in metres east and south of the anchor, with points no further apart than STEP_M: { x, y, s } and `dx`, `dy`, its direction at each. */
function measured(path, [lat0, lon0]) {
  const metres = (EQUATOR_M / 360) * Math.cos(lat0 * RAD);
  const north = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) / RAD;
  const x = [];
  const y = [];
  const s = [];
  for (let i = 0; i < path.length; i += 2) {
    const px = (path[i + 1] - lon0) * metres;
    const py = (north(lat0) - north(path[i])) * metres;
    const n = x.length;
    if (!n) {
      x.push(px); y.push(py); s.push(0);
      continue;
    }
    const [ax, ay, as] = [x[n - 1], y[n - 1], s[n - 1]];
    const length = Math.hypot(px - ax, py - ay);
    if (!(length > 0)) continue;
    const steps = Math.ceil(length / STEP_M);
    for (let k = 1; k <= steps; k++) {
      x.push(ax + ((px - ax) * k) / steps); y.push(ay + ((py - ay) * k) / steps); s.push(as + (length * k) / steps);
    }
  }
  // (from half a step before to half a step after, so that a bend between two points is not the direction)
  const n = x.length;
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);
  for (let i = 0, a = 0, b = 0; i < n; i++) {
    while (a < i - 1 && s[i] - s[a] > STEP_M / 2) a++;
    if (a === i && i > 0) a = i - 1;
    b = Math.max(b, i);
    while (b < n - 1 && s[b] - s[i] < STEP_M / 2) b++;
    const length = Math.hypot(x[b] - x[a], y[b] - y[a]) || 1;
    dx[i] = (x[b] - x[a]) / length;
    dy[i] = (y[b] - y[a]) / length;
  }
  return { x, y, s, dx, dy };
}

/** Of each point whether the kinds share their way there, by whether they were found to: with GAP_M, SHORT_M and END_M. */
function shared(found, s) {
  const n = found.length;
  const runs = [];
  for (let i = 0; i < n; i++) {
    if (!found[i]) continue;
    const last = runs.at(-1);
    if (last && s[i] - s[last[1]] <= GAP_M) last[1] = i;
    else runs.push([i, i]);
  }
  const is = new Uint8Array(n);
  for (const run of runs) {
    if (s[run[0]] <= END_M) run[0] = 0;
    if (s[n - 1] - s[run[1]] <= END_M) run[1] = n - 1;
    // (a short ride may share all of its way)
    if (s[run[1]] - s[run[0]] < Math.min(SHORT_M, 0.6 * s[n - 1])) continue;
    is.fill(1, run[0], run[1] + 1);
  }
  return is;
}

/** Values along a way, each as the mean of those EASE_M / 2 around it, by the length of way they stand for. */
function eased(values, s) {
  const n = values.length;
  const sums = new Float64Array(n); // (from the first point to this one, a value holding halfway to its neighbours)
  for (let i = 1; i < n; i++) sums[i] = sums[i - 1] + ((values[i] + values[i - 1]) / 2) * (s[i] - s[i - 1]);
  const out = new Float64Array(n);
  /** The sum up to a place between points i and i + 1. */
  const upTo = (at, i) => {
    if (i >= n - 1) return sums[n - 1];
    const t = (at - s[i]) / (s[i + 1] - s[i] || 1);
    return sums[i] + (values[i] + ((values[i + 1] - values[i]) * t) / 2) * (at - s[i]);
  };
  for (let i = 0, a = 0, b = 0; i < n; i++) {
    const [from, to] = [Math.max(0, s[i] - EASE_M / 2), Math.min(s[n - 1], s[i] + EASE_M / 2)];
    while (a < n - 1 && s[a + 1] <= from) a++;
    while (b < n - 1 && s[b + 1] <= to) b++;
    out[i] = to > from ? (upTo(to, b) - upTo(from, a)) / (to - from) : values[i];
  }
  return out;
}

/** The values where they are known, and between those as far on the way from the one to the other as they are; none known: 0. */
function between(values, known, s) {
  const out = Float64Array.from(values);
  let last = -1;
  for (let i = 0; i <= values.length; i++) {
    if (i < values.length && !known[i]) continue;
    for (let k = last + 1; k < i; k++) {
      if (last < 0) out[k] = i < values.length ? values[i] : 0;
      else out[k] = i < values.length ? values[last] + ((values[i] - values[last]) * (s[k] - s[last])) / (s[i] - s[last] || 1) : values[last];
    }
    last = i;
  }
  return out;
}

/**
 * The points of all ways, those in the same square of CELL_M in a row: which
 * way each is of, its place, and the direction there.
 * @returns { way, px, py, pdx, pdy, around } – around(x, y): where in those
 *   lists the points are that are in the square of a place or in one of the
 *   eight around it, as [from, to, from, to, …]
 */
function bySquare(lines) {
  const [column, row] = [(x) => Math.round(x / CELL_M), (y) => Math.round(y / CELL_M)];
  const cells = new Map(); // square → { count, from }
  const squares = lines.map(({ x, y }) => Array.from(x, (_, i) => {
    const key = column(x[i]) * 1e6 + row(y[i]);
    let cell = cells.get(key);
    if (!cell) cells.set(key, cell = { count: 0, from: 0 });
    cell.count += 1;
    return cell;
  }));
  let count = 0;
  for (const cell of cells.values()) {
    cell.from = cell.next = count;
    count += cell.count;
  }
  const way = new Int32Array(count);
  const [px, py, pdx, pdy] = Array.from({ length: 4 }, () => new Float64Array(count));
  squares.forEach((list, k) => list.forEach((cell, i) => {
    const at = cell.next++;
    way[at] = k;
    px[at] = lines[k].x[i];
    py[at] = lines[k].y[i];
    pdx[at] = lines[k].dx[i];
    pdy[at] = lines[k].dy[i];
  }));
  let last = { key: NaN, ranges: [] };
  const around = (x, y) => {
    const key = column(x) * 1e6 + row(y);
    if (key !== last.key) {
      const ranges = [];
      for (let right = -1; right <= 1; right++) {
        for (let down = -1; down <= 1; down++) {
          const cell = cells.get(key + right * 1e6 + down);
          if (cell) ranges.push(cell.from, cell.from + cell.count);
        }
      }
      last = { key, ranges };
    }
    return last.ranges;
  };
  return { way, px, py, pdx, pdy, around };
}

/**
 * Ways laid out: where kinds of transport share their way, side by side.
 * Worked out once for all zooms, and drawn at one with strand().
 * @param ways [{ mode, path }]: the kind and the way [lat, lon, …]
 * @param order the kinds in the order they lie in beside each other, seen in the direction of the way from the left
 * @returns { anchor, strand } – the place [lat, lon] the strands are drawn
 *   from; and strand(k, scale, size), the way number k as [x, y, …] in pixels
 *   east and south of it, with `scale` pixels to a metre there, and strands
 *   `size` times as wide and as far apart as on a page one sits before
 */
export function layOut(ways, order) {
  const drawn = ways.filter(({ path }) => path.length);
  const anchor = drawn.length ? [0, 1].map((k) => {
    const all = drawn.flatMap(({ path }) => [path[k], path.at(k - 2)]);
    return (Math.min(...all) + Math.max(...all)) / 2;
  }) : [0, 0];
  const lines = ways.map(({ path }) => measured(path, anchor));
  const kinds = [...new Set(ways.map(({ mode }) => mode))].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  const kindOf = ways.map(({ mode }) => kinds.indexOf(mode));

  // The one the others beside it follow: of the first kind there the longest
  // way, and of those as long always the same, however the list is in order.
  const length = (k) => lines[k].s.at(-1) ?? 0;
  const texts = kinds.length > 1 ? ways.map(({ path }) => path.join()) : [];
  const ranked = ways.map((_, k) => k).sort((a, b) => kindOf[a] - kindOf[b] || length(b) - length(a) || (texts[a] < texts[b] ? -1 : 1));
  const rank = [];
  ranked.forEach((k, i) => { rank[k] = i; });

  const { way, px, py, pdx, pdy, around } = bySquare(kinds.length > 1 ? lines : []);

  // This part takes by far the longest, and the page stands still for it: it
  // goes over all points of all ways, with those of the others around each.
  const across = new Float64Array(ways.length); // (of each way how far it is from a point, squared, and by which point of it)
  const at = new Int32Array(ways.length);
  const beside = lines.map((line, own) => {
    if (kinds.length < 2 || line.x.length < 2) return null;
    const { x, y, s, dx, dy } = line;
    const n = x.length;
    // Of each kind where it is found beside this way, and how far that is; and
    // of the way of it that has the first rank there the step across to it,
    // and whether it runs the other way round.
    const found = kinds.map(() => new Uint8Array(n));
    const far = kinds.map(() => new Float64Array(n));
    const first = kinds.map((_, kind) => (kind > kindOf[own] ? null : { is: new Uint8Array(n), x: new Float64Array(n), y: new Float64Array(n), turned: new Int8Array(n) }));
    let looked = 0;
    for (let i = 0; i < n; i++) {
      if (i && i < n - 1 && s[i] - looked < LOOK_M) continue; // (as in a gap)
      looked = s[i];
      at.fill(-1);
      let any = false;
      const ranges = around(x[i], y[i]);
      for (let r = 0; r < ranges.length; r += 2) {
        for (let c = ranges[r]; c < ranges[r + 1]; c++) {
          const rx = px[c] - x[i];
          const ry = py[c] - y[i];
          const along = rx * pdx[c] + ry * pdy[c];
          if (along > 0.75 * STEP_M || along < -0.75 * STEP_M) continue;
          const same = dx[i] * pdx[c] + dy[i] * pdy[c];
          if (same < SHARED_TURN && same > -SHARED_TURN) continue;
          const k = way[c];
          const ax = rx - along * pdx[c];
          const ay = ry - along * pdy[c];
          const off = ax * ax + ay * ay;
          if (k === own || off > SHARED_M * SHARED_M || (at[k] >= 0 && off >= across[k])) continue;
          any = true;
          across[k] = off;
          at[k] = c;
        }
      }
      if (!any) continue;
      for (const k of ranked) {
        const c = at[k];
        if (c < 0) continue;
        const kind = kindOf[k];
        const off = Math.sqrt(across[k]);
        if (!found[kind][i] || off < far[kind][i]) far[kind][i] = off;
        found[kind][i] = 1;
        if (rank[k] > rank[own] || first[kind].is[i]) continue;
        const along = (px[c] - x[i]) * pdx[c] + (py[c] - y[i]) * pdy[c];
        first[kind].is[i] = 1;
        first[kind].x[i] = px[c] - x[i] - along * pdx[c];
        first[kind].y[i] = py[c] - y[i] - along * pdy[c];
        first[kind].turned[i] = dx[i] * pdx[c] + dy[i] * pdy[c] < 0 ? -1 : 1;
      }
    }
    const others = [];
    const any = new Uint8Array(n);
    kinds.forEach((_, kind) => {
      if (kind === kindOf[own]) return;
      const is = shared(found[kind], s);
      if (!is.includes(1)) return;
      for (let i = 0; i < n; i++) any[i] |= is[i];
      others.push({ kind, is, side: kind < kindOf[own] ? 1 : -1, there: eased(is, s), far: eased(between(far[kind], found[kind], s), s) });
    });
    if (!others.length) return null;
    // The step to the way that all beside each other follow there, and
    // whether that runs the other way round.
    const led = new Uint8Array(n);
    const stepX = new Float64Array(n);
    const stepY = new Float64Array(n);
    const turned = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      if (!any[i] || !found.some((is) => is[i])) continue; // (in a gap: as before and after it)
      const lead = first.find((one, kind) => one?.is[i] && (kind === kindOf[own] || others.some((other) => other.kind === kind && other.is[i])));
      led[i] = 1;
      stepX[i] = lead ? lead.x[i] : 0;
      stepY[i] = lead ? lead.y[i] : 0;
      turned[i] = lead ? lead.turned[i] : 1;
    }
    const is = Float64Array.from(any);
    const over = (values) => eased(between(values, led, s).map((value, i) => value * is[i]), s);
    return { others, stepX: over(stepX), stepY: over(stepY), turned: between(turned, led, s) };
  });

  /** The way number k at a scale: see layOut(). */
  function strand(k, scale, size = 1) {
    const { x, y, s } = lines[k];
    const n = x.length;
    const by = beside[k];
    const points = [];
    const along = [];
    if (!by) {
      for (let i = 0; i < n; i++) {
        const [px, py] = [x[i] * scale, y[i] * scale];
        const m = points.length;
        if (m && i < n - 1 && Math.abs(px - points[m - 2]) + Math.abs(py - points[m - 1]) < 1) continue;
        points.push(px, py);
        along.push(s[i]);
      }
      return Object.assign(points, { along });
    }
    const lanes = [];
    let lastLane = 0;
    for (let i = 0; i < n; i++) {
      let lane = 0;
      for (const { side, there, far } of by.others) if (there[i] > 0) lane += side * there[i] * together((far[i] * scale) / size);
      lane *= ((APART_PX * size) / 2) * (by.turned[i] < 0 ? -1 : 1);
      const step = together((Math.hypot(by.stepX[i], by.stepY[i]) * scale) / size);
      const [px, py] = [(x[i] + by.stepX[i] * step) * scale, (y[i] + by.stepY[i] * step) * scale];
      const m = points.length;
      const reach = lane || lastLane ? ROUGH_PX * size : 1;
      if (m && i < n - 1 && Math.hypot(px - points[m - 2], py - points[m - 1]) < reach) continue;
      points.push(px, py);
      along.push(s[i]);
      lanes.push(lane);
      lastLane = lane;
    }
    // (across the way as it is on the screen, from the point before to the one after)
    const out = new Array(points.length);
    const last = lanes.length - 1;
    for (let i = 0; i <= last; i++) {
      const [a, b] = [2 * Math.max(0, i - 1), 2 * Math.min(last, i + 1)];
      const [ex, ey] = [points[b] - points[a], points[b + 1] - points[a + 1]];
      const length = Math.hypot(ex, ey) || 1;
      out[2 * i] = points[2 * i] - (ey / length) * lanes[i];
      out[2 * i + 1] = points[2 * i + 1] + (ex / length) * lanes[i];
    }
    return Object.assign(out, { along });
  }
  return { anchor, strand };
}

// The names of the lines on their ways. How far apart the places are that are
// tried for one, how much it keeps from what it must not cover, and how much
// from other names where there is room for that, in pixels: names in a heap
// hide what they name.
const PLACE_STEP_PX = 10;
const CLEAR_PX = 3;
const SPREAD_PX = 40;

const lengths = new WeakMap(); // the points of a way → how long it is up to each of them
function lengthsOf(points) {
  let sums = lengths.get(points);
  if (!sums) {
    sums = new Float64Array(points.length / 2);
    for (let i = 1; i < sums.length; i++) sums[i] = sums[i - 1] + Math.hypot(points[2 * i] - points[2 * i - 2], points[2 * i + 1] - points[2 * i - 1]);
    lengths.set(points, sums);
  }
  return sums;
}

/** How far along its way each point is, the same at every scale: in metres as strand() has it (`along`), which leaves out other points at each; else in shares of its length. */
const alongOf = (points) => points.along ?? lengthsOf(points).map((sum, _, sums) => sum / (sums.at(-1) || 1));

/**
 * Where the names of lines go on the map, each on its way: in the middle of
 * the longest part of it in sight, or as near to that as there is room, clear
 * of what must not be covered and well apart from the other names, or at least
 * clear of them. The first of them has the choice. Of the ways of a line
 * those that come first take the name where there is room on one. A name that
 * has a place keeps it, as the map moves and as others come, for as long as it
 * is in sight and free.
 * @param labels [{ key, w, h, lines: [{ way, points, first }] }]: how large
 *   the name is, and the ways of the line – what tells one from another, its
 *   points [x, y, …] as strand() has them, and whether it is one of those that
 *   come first
 * @param at { x, y, turn }: where the anchor of those points is on the screen, and by which angle they are turned around it
 * @param view { width, height, covered, taken }: the size of the map, the
 *   boxes [left, top, width, height] of the cards that lie on it, and of what no name is to cover
 * @param before what this has returned for the frame before
 * @returns Map key → { x, y, way, along }: the middle of the name, and how far
 *   along which way that is (alongOf); without those there is no room for
 */
export function placeLabels(labels, { x: x0, y: y0, turn }, { width, height, covered, taken }, before = new Map()) {
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const placed = new Map();
  const names = [];
  const free = (x, y, w, h, boxes, apart = CLEAR_PX) => boxes.every(([left, top, across, down]) => x + w / 2 + apart <= left || x - w / 2 - apart >= left + across || y + h / 2 + apart <= top || y - h / 2 - apart >= top + down);
  const inView = (x, y, w, h) => x >= w / 2 + CLEAR_PX && x <= width - w / 2 - CLEAR_PX && y >= h / 2 + CLEAR_PX && y <= height - h / 2 - CLEAR_PX;
  /** The place on the screen so far along a way (by `sums`), between the points i - 1 and i. */
  const placeAt = (points, sums, far, i) => {
    const t = (far - sums[i - 1]) / (sums[i] - sums[i - 1] || 1);
    const px = points[2 * i - 2] + t * (points[2 * i] - points[2 * i - 2]);
    const py = points[2 * i - 1] + t * (points[2 * i + 1] - points[2 * i - 1]);
    return { x: x0 + px * cos - py * sin, y: y0 + px * sin + py * cos };
  };
  const clear = ({ x, y }, { w, h }, apart = CLEAR_PX) => free(x, y, w, h, taken) && free(x, y, w, h, names, apart);
  const put = ({ x, y, way, along }, { key, w, h }) => {
    placed.set(key, { x, y, way, along });
    names.push([x - w / 2, y - h / 2, w, h]);
  };
  const waysOf = ({ w, lines }) => lines.map(({ way, points, first = false }) => ({ way, points, first, sums: lengthsOf(points) })).filter(({ sums }) => sums.at(-1) >= w);
  /** The place a name has had, where it can keep it: { x, y, way, along, first }, or null. */
  const keptOf = (label) => {
    const { key, w, h } = label;
    const kept = before.get(key);
    const same = kept && waysOf(label).find(({ way }) => way === kept.way);
    if (!same) return null;
    const { points } = same;
    const along = alongOf(points);
    let [low, high] = [1, along.length - 1];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (along[middle] < kept.along) low = middle + 1;
      else high = middle;
    }
    const place = placeAt(points, along, kept.along, low);
    if (!inView(place.x, place.y, w, h) || !free(place.x, place.y, w, h, covered) || !clear(place, label)) return null;
    return { ...place, way: kept.way, along: kept.along, first: same.first };
  };
  // (those that keep their place, before any other is put on it; not on a way that comes after another of its own)
  for (const label of labels) {
    const kept = keptOf(label);
    if (kept && (kept.first || !label.lines.some(({ first }) => first))) put(kept, label);
  }
  for (const label of labels) {
    const { key, w, h } = label;
    if (placed.has(key)) continue;
    // (the parts of its ways where a name would be in sight, as places PLACE_STEP_PX apart)
    const runs = [];
    for (const { way, points, sums, first } of waysOf(label)) {
      const along = alongOf(points);
      let run = null;
      for (let i = 1; i < sums.length; i++) {
        const [a, b] = [placeAt(points, sums, sums[i - 1], i), placeAt(points, sums, sums[i], i)];
        if (Math.max(a.x, b.x) < 0 || Math.min(a.x, b.x) > width || Math.max(a.y, b.y) < 0 || Math.min(a.y, b.y) > height) {
          run = null;
          continue;
        }
        // (only what of a long stretch can be in view)
        const length = sums[i] - sums[i - 1];
        const reach = width + height;
        const nearest = Math.max(0, Math.min(1, ((width / 2 - a.x) * (b.x - a.x) + (height / 2 - a.y) * (b.y - a.y)) / (length * length || 1))) * length;
        const until = Math.min(length, nearest + reach);
        for (let far = Math.ceil((sums[i - 1] + Math.max(0, nearest - reach)) / PLACE_STEP_PX) * PLACE_STEP_PX; far <= sums[i - 1] + until; far += PLACE_STEP_PX) {
          const place = placeAt(points, sums, far, i);
          if (!inView(place.x, place.y, w, h) || !free(place.x, place.y, w, h, covered)) {
            run = null;
            continue;
          }
          if (!run) runs.push(run = Object.assign([], { first }));
          run.push({ ...place, way, along: along[i - 1] + ((far - sums[i - 1]) / (length || 1)) * (along[i] - along[i - 1]) });
        }
      }
    }
    runs.sort((a, b) => b.length - a.length);
    const placeIn = (those) => {
      const tried = those.map((run) => {
        const middle = (run.length - 1) / 2;
        return run.map((place, k) => ({ place, off: Math.abs(k - middle) })).sort((a, b) => a.off - b.off).map(({ place }) => place);
      }).flat();
      return tried.find((one) => clear(one, label, SPREAD_PX)) ?? tried.find((one) => clear(one, label));
    };
    const place = placeIn(runs.filter(({ first }) => first)) ?? keptOf(label) ?? placeIn(runs.filter(({ first }) => !first));
    if (place) put(place, label);
  }
  return placed;
}
