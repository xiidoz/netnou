// The favourites of a visitor (public/favourites.js, #245): what is kept of
// them in the browser, and when a stop or a line of another timetable is the
// one kept. Where they are in the search: test/search.test.js.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { favouritesFrom, isFavourite, lineFavourite, routeFavourite, sameLine, sameRoute, sameStop, stopFavourite, stopNamedAt, withChoice, withFavourite } from '../public/favourites.js';

const PLAERRER = { name: 'Nürnberg Plärrer', lat: 49.44809, lon: 11.0648 };
const U1 = { name: 'U1', mode: 'subway', agency: 'VerkehrsAG Nürnberg', lat: 49.44428, lon: 11.05986 };

test('what was stored is taken as far as it has the shape of favourites', () => {
  const none = { stops: [], lines: [], routes: [] };
  for (const stored of [null, undefined, 'x', 3, [], {}, { stops: 'x', lines: {} }]) assert.deepEqual(favouritesFrom(stored), none);
  assert.deepEqual(favouritesFrom({
    stops: [PLAERRER, { name: 'no place' }, { name: 1, lat: 2, lon: 3 }, null, { ...PLAERRER, lat: Number.NaN }, { ...PLAERRER, id: '123' }, { ...PLAERRER, modes: ['tram', 3] }],
    lines: [U1, { ...U1, mode: undefined }, PLAERRER],
    more: [1],
  }), { stops: [PLAERRER, PLAERRER, PLAERRER], lines: [U1], routes: [] });
  // (a stop keeps the kinds that call there, where they were kept)
  assert.deepEqual(favouritesFrom({ stops: [{ ...PLAERRER, modes: ['subway', 'tram'] }] }).stops, [{ ...PLAERRER, modes: ['subway', 'tram'] }]);
  // (a line kept while the feed wrote a code before its operator's name is the line of that operator now, #305)
  const s1 = { name: 'S1', mode: 'suburban', agency: 'DB Regio AG Bayern', lat: 49.56472, lon: 11.13972 };
  assert.deepEqual(favouritesFrom({ lines: [{ ...s1, agency: '800721 DB Regio AG Bayern' }, s1] }).lines, [s1, s1]);
  assert.ok(isFavourite(favouritesFrom({ lines: [{ ...s1, agency: '800721 DB Regio AG Bayern' }] }), 'lines', s1));
});

// Routes (#476): from a stop, or from where the visitor is (null), to another.
const ERLANGEN = { name: 'Erlangen', lat: 49.59589, lon: 11.00201 };

test('a route is kept with its two ends, or from wherever the visitor is, and is the same one by both of them (#476)', () => {
  const ends = { from: { ...PLAERRER, id: '1', lat: 49.448093, town: 'Nürnberg', path: 'stop/x' }, to: { ...ERLANGEN, id: '2', town: null } };
  assert.deepEqual(routeFavourite(ends), { from: PLAERRER, to: ERLANGEN });
  assert.deepEqual(routeFavourite(ends, true), { from: null, to: ERLANGEN });
  const [there, back, mine] = [{ from: PLAERRER, to: ERLANGEN }, { from: ERLANGEN, to: PLAERRER }, { from: null, to: ERLANGEN }];
  assert.deepEqual([[there, there], [there, back], [there, mine], [mine, mine], [mine, { from: null, to: PLAERRER }]].map(([a, b]) => sameRoute(a, b)), [true, false, false, true, false]);
  // (in another timetable a stop may have moved a little)
  assert.ok(sameRoute(there, { from: { ...PLAERRER, lat: PLAERRER.lat + 0.005 }, to: ERLANGEN }));
  const kept = withFavourite(withFavourite(favouritesFrom(null), 'routes', there, true), 'routes', mine, true);
  assert.deepEqual(kept.routes, [there, mine]);
  assert.deepEqual([isFavourite(kept, 'routes', there), isFavourite(kept, 'routes', back)], [true, false]);
  assert.deepEqual(withFavourite(kept, 'routes', there, false).routes, [mine]);
  assert.deepEqual(favouritesFrom(JSON.parse(JSON.stringify(kept))), kept);
  assert.deepEqual(favouritesFrom({ routes: [there, mine, { to: { name: 'no place' } }, { from: 'x', to: ERLANGEN }, { from: PLAERRER }, null, { ...there, more: 1 }] }).routes, [there, mine, there]);
});

test('a stop and a line are kept as their answers say them, to 1e-5 degrees', () => {
  const modes = ['subway', 'tram', 'bus'];
  assert.deepEqual(stopFavourite({ id: '258216', name: 'Nürnberg Plärrer', lat: 49.448093, lon: 11.064804, departures: [] }, modes), { ...PLAERRER, modes });
  assert.deepEqual(lineFavourite({ name: 'U1', mode: 'subway', agency: 'VerkehrsAG Nürnberg', at: [49.444281, 11.059857], vehicles: [] }), U1);
});

test('a stop of the same name up to 1 km away is the one kept, a line of the same name, mode and operator up to 10 km', () => {
  assert.ok(sameStop(PLAERRER, { ...PLAERRER, lat: PLAERRER.lat + 0.008 }));
  assert.ok(!sameStop(PLAERRER, { ...PLAERRER, lat: PLAERRER.lat + 0.01 }));
  assert.ok(!sameStop(PLAERRER, { ...PLAERRER, name: 'Hersbruck Plärrer' }));
  assert.ok(sameLine(U1, { ...U1, lat: U1.lat + 0.08 }));
  assert.ok(!sameLine(U1, { ...U1, lat: U1.lat + 0.1 }));
  assert.ok(!sameLine(U1, { ...U1, mode: 'bus' }));
  assert.ok(!sameLine(U1, { ...U1, agency: 'Stadtwerke München' }));
});

test('a line kept as a tram is the bus the page shows it as, where the timetable gives that bus as a tram (#358)', () => {
  const tram65 = { name: '65', mode: 'tram', agency: 'VerkehrsAG Nürnberg', lat: 49.44137, lon: 11.08937 };
  const bus65 = lineFavourite({ name: '65', mode: 'bus', agency: 'VerkehrsAG Nürnberg', at: [49.44137, 11.08937], listed: { modes: ['tram'], partly: false } });
  assert.deepEqual(bus65.listed, ['tram']);
  assert.ok(sameLine(tram65, bus65));
  assert.ok(isFavourite({ stops: [], lines: [tram65] }, 'lines', bus65));
  assert.ok(!sameLine({ ...tram65, mode: 'subway' }, bus65));
  assert.ok(!sameLine(tram65, { ...bus65, listed: undefined }));
  // (no longer one: the one kept as a tram goes; made one: kept as the bus, without what the timetable gives)
  assert.deepEqual(withFavourite({ stops: [], lines: [tram65] }, 'lines', bus65, false).lines, []);
  assert.deepEqual(withFavourite({ stops: [], lines: [] }, 'lines', bus65, true).lines, [{ name: '65', mode: 'bus', agency: 'VerkehrsAG Nürnberg', lat: 49.44137, lon: 11.08937 }]);
});

test('a stop or a line is made a favourite at the end of the list, and is one no longer with every one kept for it', () => {
  let favourites = favouritesFrom(null);
  assert.ok(!isFavourite(favourites, 'stops', PLAERRER));
  favourites = withFavourite(favourites, 'stops', PLAERRER, true);
  favourites = withFavourite(favourites, 'lines', U1, true);
  const hbf = { name: 'Nürnberg Hbf', lat: 49.44561, lon: 11.08299 };
  favourites = withFavourite(favourites, 'stops', hbf, true);
  assert.deepEqual(favourites, { stops: [PLAERRER, hbf], lines: [U1], routes: [] });
  assert.ok(isFavourite(favourites, 'stops', { ...PLAERRER, lon: 11.065 }));
  assert.ok(isFavourite(favourites, 'lines', U1));
  assert.ok(!isFavourite(favourites, 'lines', { ...U1, name: 'U2' }));
  // (the same stop once more, moved a little: kept once, where it is now)
  const moved = { ...PLAERRER, lat: 49.4482 };
  assert.deepEqual(withFavourite(favourites, 'stops', moved, true).stops, [hbf, moved]);
  assert.deepEqual(withFavourite({ ...favourites, stops: [PLAERRER, hbf, moved] }, 'stops', PLAERRER, false).stops, [hbf]);
  assert.deepEqual(withFavourite(favourites, 'lines', U1, false), { stops: [PLAERRER, hbf], lines: [], routes: [] });
});

test('a favourite stop keeps the lines chosen of it, in its place in the list (#164)', () => {
  const lines = ['subway/u1~nuernberg-weisser-turm'];
  assert.deepEqual(stopFavourite({ name: 'Nürnberg Plärrer', lat: 49.44809, lon: 11.0648 }, ['subway'], lines), { ...PLAERRER, modes: ['subway'], lines });
  // (what was stored: a list of texts, else nothing)
  assert.deepEqual(favouritesFrom({ stops: [{ ...PLAERRER, lines }, { ...PLAERRER, lines: [] }, { ...PLAERRER, lines: 'tram/4' }] }).stops, [{ ...PLAERRER, lines }, PLAERRER, PLAERRER]);
  const hbf = { name: 'Nürnberg Hbf', lat: 49.44561, lon: 11.08299 };
  let favourites = { stops: [PLAERRER, hbf], lines: [] };
  favourites = withChoice(favourites, { ...PLAERRER, lat: 49.4482 }, lines);
  assert.deepEqual(favourites.stops, [{ ...PLAERRER, lines }, hbf]);
  assert.deepEqual(withChoice(favourites, PLAERRER, []).stops, [PLAERRER, hbf]);
  // (a stop that is no favourite: nothing changes)
  assert.deepEqual(withChoice(favourites, { name: 'Fürth Rathaus', lat: 49.47765, lon: 10.98859 }, lines), favourites);
});

// A favourite's link names its stop by its name and place (stopPathAt). The
// page finds what it holds of that stop under the stop's own address by it,
// as api/address finds the stop (#363).
test('an address by name and place names the stop of that name nearest its place, up to STOP_REACH_M away', () => {
  const stops = [
    { name: 'Nürnberg Plärrer', lat: 49.44809, lon: 11.0648 },
    { name: 'Nürnberg Hauptbahnhof', lat: 49.4467, lon: 11.0828 },
    // (a stop of the name farther away, and the first held again later: of the same stop, the later)
    { name: 'Nürnberg Plärrer', lat: 49.455, lon: 11.07 },
    { name: 'Nürnberg Plärrer', lat: 49.44809, lon: 11.0648 },
  ];
  assert.equal(stopNamedAt('stop/nuernberg-plaerrer@49.4480,11.0620', stops), 3);
  assert.equal(stopNamedAt('stop/nuernberg-plaerrer@49.4550,11.0700', stops), 2);
  assert.equal(stopNamedAt('stop/nuernberg-hauptbahnhof@49.4467,11.0828', stops), 1);
  // (not of another name, not farther away than a stop moves, nor an address that names no place)
  assert.equal(stopNamedAt('stop/fuerth-hauptbahnhof@49.4467,11.0828', stops), -1);
  assert.equal(stopNamedAt('stop/nuernberg-plaerrer@49.4700,11.0620', stops), -1);
  assert.equal(stopNamedAt('stop/nuernberg-plaerrer', stops), -1);
  assert.equal(stopNamedAt('line/vag/subway/u1', stops), -1);
  assert.equal(stopNamedAt('stop/nuernberg-plaerrer@49.4480,11.0620', [{}, { name: 'Nürnberg Plärrer' }]), -1);
});
