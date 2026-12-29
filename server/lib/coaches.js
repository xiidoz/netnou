// Long-distance buses (#457). A timetable gives nearly all of them the route
// type of a bus, and a rider with a ticket for local transport cannot take
// them. They are told by where they go, as no operator has to be named for that
// and no new one is missed: a regional bus that goes as far as they do stops
// every few kilometres, and one with stretches as long ends sooner.
//
// Measured on the timetable of all of Germany (December 2026): all 291 lines
// of long-distance buses are found, by at least one trip each, and no other. The
// one with the shortest reach goes 126 km, the farthest regional bus with
// stretches like theirs 105 km, but for those in the place of a train.

/** Of the stretches between its stops half are at least this long, … */
const STRETCH_M = 10_000;
/** … and two of its stops lie this far apart, as the crow flies. */
const REACH_M = 110_000;
// A bus in the place of a train goes by the train's name. That of a regional one is ridden with a ticket for local transport.
const REGIONAL_TRAIN = /^(S|RB|RE|IRE|MEX|FEX)\s?\d/;

const metres = (lat1, lon1, lat2, lon2) => Math.hypot((lon2 - lon1) * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180), lat2 - lat1) * 111_320;

/**
 * Which routes are long-distance buses: a 1 for each of them. That is one
 * which the feed gives as a coach service (the extended route types 200 to
 * 299), and a bus with a trip that goes far with long stretches between its
 * stops: then all its trips count, also those that go a part of the way.
 * @param schedule a Schedule (timetable.js)
 * @param routes its routes: their `type` and `short` name
 * @param modes the mode of each route (routeMode in timetable.js)
 */
export function findCoaches({ tripRoute, tripPattern, patternStart, patternStops, stops: { lat, lon } }, routes, modes) {
  const coach = new Uint8Array(modes.length);
  const asked = new Uint8Array(modes.length); // (buses that may be one)
  for (let r = 0; r < modes.length; r++) {
    if (routes.type[r] >= 200 && routes.type[r] < 300) coach[r] = 1;
    else asked[r] = modes[r] === 'bus' && !REGIONAL_TRAIN.test(routes.short[r] ?? '') ? 1 : 0;
  }
  const goesFar = (pattern) => {
    const at = patternStops.subarray(patternStart[pattern], patternStart[pattern + 1]);
    const apart = (a, b) => metres(lat[at[a]], lon[at[a]], lat[at[b]], lon[at[b]]);
    const stretches = Array.from({ length: at.length - 1 }, (_, k) => apart(k, k + 1)).sort((a, b) => a - b);
    if (!(stretches[stretches.length >> 1] >= STRETCH_M)) return false;
    for (let a = 0; a < at.length; a++) for (let b = a + 1; b < at.length; b++) if (apart(a, b) >= REACH_M) return true;
    return false;
  };
  const far = new Map(); // (pattern → whether it does: many trips have the same)
  for (let t = 0; t < tripRoute.length; t++) {
    const r = tripRoute[t];
    if (!asked[r] || coach[r]) continue;
    const pattern = tripPattern[t];
    if (!far.has(pattern)) far.set(pattern, goesFar(pattern));
    if (far.get(pattern)) coach[r] = 1;
  }
  return coach;
}
