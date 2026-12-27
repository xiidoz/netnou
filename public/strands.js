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
 * Ways laid out: where kinds of transport share their way, side by side.
 * Worked out once for all zooms, and drawn at one with strand().
 * @param ways [{ mode, path }]: the kind and the way [lat, lon, …]
 * @param order the kinds in the order they lie in beside each other, seen in the direction of the way from the left
 * @returns { anchor, strand } – the place [lat, lon] the strands are drawn
 *   from; and strand(k, scale), the way number k as [x, y, …] in pixels east
 *   and south of it, with `scale` pixels to a metre there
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

  // (the points of all ways by the square they are in)
  const cells = new Map();
  const cellOf = (x, y) => Math.round(x / CELL_M) * 1e6 + Math.round(y / CELL_M);
  if (kinds.length > 1) {
    lines.forEach(({ x, y }, k) => {
      for (let i = 0; i < x.length; i++) {
        const cell = cellOf(x[i], y[i]);
        const there = cells.get(cell);
        if (there) there.push(k, i);
        else cells.set(cell, [k, i]);
      }
    });
  }

  const beside = lines.map((line, own) => {
    if (kinds.length < 2 || line.x.length < 2) return null;
    const { x, y, s, dx, dy } = line;
    const n = x.length;
    // Of each other kind where it is found beside this way, and how far; and
    // of each way beside it, by its rank, the step across to it.
    const found = kinds.map(() => new Uint8Array(n));
    const far = kinds.map(() => new Float64Array(n));
    const steps = Array.from({ length: n }, () => null);
    for (let i = 0; i < n; i++) {
      const by = new Map(); // way → [how far, x, y, same direction]
      for (let cx = -1; cx <= 1; cx++) {
        for (let cy = -1; cy <= 1; cy++) {
          const there = cells.get(cellOf(x[i] + cx * CELL_M, y[i] + cy * CELL_M));
          if (!there) continue;
          for (let c = 0; c < there.length; c += 2) {
            const k = there[c];
            if (k === own) continue;
            const { x: ox, y: oy, dx: odx, dy: ody } = lines[k];
            const j = there[c + 1];
            const same = dx[i] * odx[j] + dy[i] * ody[j];
            if (Math.abs(same) < SHARED_TURN) continue;
            const [rx, ry] = [ox[j] - x[i], oy[j] - y[i]];
            const along = rx * odx[j] + ry * ody[j];
            if (Math.abs(along) > 0.75 * STEP_M) continue;
            const [ax, ay] = [rx - along * odx[j], ry - along * ody[j]];
            const across = Math.hypot(ax, ay);
            if (across > SHARED_M || across >= (by.get(k)?.[0] ?? Infinity)) continue;
            by.set(k, [across, ax, ay, Math.sign(same)]);
          }
        }
      }
      for (const [k, [across]] of by) {
        const kind = kindOf[k];
        if (kind === kindOf[own] || (found[kind][i] && far[kind][i] <= across)) continue;
        found[kind][i] = 1;
        far[kind][i] = across;
      }
      if (by.size) steps[i] = by;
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
      if (!any[i] || !steps[i]) continue; // (in a gap: as before and after it)
      let lead = own;
      for (const k of steps[i].keys()) {
        if (rank[k] < rank[lead] && (kindOf[k] === kindOf[own] || others.some(({ kind, is }) => kind === kindOf[k] && is[i]))) lead = k;
      }
      const [, ax, ay, same] = lead === own ? [0, 0, 0, 1] : steps[i].get(lead);
      led[i] = 1;
      stepX[i] = ax;
      stepY[i] = ay;
      turned[i] = same;
    }
    const is = Float64Array.from(any);
    const over = (values) => eased(between(values, led, s).map((value, i) => value * is[i]), s);
    return { others, stepX: over(stepX), stepY: over(stepY), turned: between(turned, led, s) };
  });

  /** The way number k at a scale: see layOut(). */
  function strand(k, scale) {
    const { x, y } = lines[k];
    const n = x.length;
    const by = beside[k];
    const points = [];
    if (!by) {
      for (let i = 0; i < n; i++) {
        const [px, py] = [x[i] * scale, y[i] * scale];
        const m = points.length;
        if (m && i < n - 1 && Math.abs(px - points[m - 2]) + Math.abs(py - points[m - 1]) < 1) continue;
        points.push(px, py);
      }
      return points;
    }
    const lanes = [];
    let lastLane = 0;
    for (let i = 0; i < n; i++) {
      let lane = 0;
      for (const { side, there, far } of by.others) if (there[i] > 0) lane += side * there[i] * together(far[i] * scale);
      lane *= (APART_PX / 2) * (by.turned[i] < 0 ? -1 : 1);
      const step = together(Math.hypot(by.stepX[i], by.stepY[i]) * scale);
      const [px, py] = [(x[i] + by.stepX[i] * step) * scale, (y[i] + by.stepY[i] * step) * scale];
      const m = points.length;
      const reach = lane || lastLane ? ROUGH_PX : 1;
      if (m && i < n - 1 && Math.hypot(px - points[m - 2], py - points[m - 1]) < reach) continue;
      points.push(px, py);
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
    return out;
  }
  return { anchor, strand };
}
