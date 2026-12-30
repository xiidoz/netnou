// The search for stops, lines and towns (public/search.js) needs no browser and is
// run as it is, on a list as the server makes it (server/lib/search-list.js).
// The stops and lines are real ones of the default area, with their positions
// and with how much service they have in a timetable of October 2026.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildIndex, favouritesIn, search, searchLines, searchTowns, wordsOf } from '../public/search.js';
import { fold } from '../public/stops.js';
import { searchList } from '../server/lib/search-list.js';
import { MODES } from '../server/lib/timetable.js';

// [name, lat, lon, service, modes]
const STOPS = [
  ['Nürnberg Hbf', 49.44561, 11.08299, 13695, ['subway', 'tram', 'bus', 'suburban', 'regional', 'longdistance']],
  ['Nürnberg Plärrer', 49.44809, 11.0648, 9098, ['subway', 'tram', 'bus']],
  ['Fürth (Bay) Hbf', 49.46971, 10.98999, 6844, ['subway', 'bus', 'suburban', 'regional']],
  ['Fürth Rathaus', 49.47765, 10.98859, 4714, ['subway', 'bus']],
  ['Erlangen', 49.59583, 11.00164, 3863, ['bus', 'suburban', 'regional', 'longdistance']],
  ['Erlangen Neuer Markt / Rathaus', 49.59113, 11.00676, 2469, ['bus']],
  ['Nürnberg Rathaus', 49.45581, 11.07919, 2078, ['bus']],
  ['Bamberg, Bahnhof/Ludwigstr.', 49.90098, 10.89778, 1303, ['bus']],
  ['Nürnberg, Eibach Bf/Hafenstr.', 49.40829, 11.04757, 871, ['bus']],
  ['Nürnberg Hauptmarkt', 49.45438, 11.07633, 822, ['bus']],
  ['Erlangen Hauptfeuerwache', 49.59206, 10.99917, 566, ['bus']],
  ['Fürth G.-Hauptmann-Str.', 49.45621, 10.99913, 349, ['bus']],
  ['Erlangen Berliner Pl.', 49.58621, 11.01755, 310, ['bus']],
  ['Weißenstadt, Poststraße', 50.1037, 11.88871, 125, ['bus']],
  ['Hersbruck Plärrer', 49.50526, 11.43553, 90, ['bus']],
  ['Buchdorf, Alte B2', 48.78667, 10.81775, 44, ['bus']],
];
// [name, mode, agency, to, lat, lon, service]
const LINES = [
  ['U1', 'subway', 'VerkehrsAG Nürnberg', ['Fürth Hardhöhe', 'Langwasser Süd'], 49.44428, 11.05986, 1911],
  ['U2', 'subway', 'VerkehrsAG Nürnberg', ['Röthenbach', 'Flughafen'], 49.45368, 11.07609, 1419],
  ['S1', 'suburban', 'DB Regio AG Bayern', ['Hartmannshof', 'Forchheim(Oberfr)'], 49.53086, 11.13879, 227],
  ['S1', 'bus', 'DB Regio AG Bayern', ['Bahnhof (links Pegnitz), Hersbruck', 'Hartmannshof Bahnhof, Pommelsbrunn'], 49.55944, 11.23733, 8],
  ['33', 'bus', 'Stadtverkehr Fürth', ['Fürth Hauptbahnhof', 'Flughafen N U E'], 49.48582, 11.03156, 296],
  ['330', 'bus', 'Ostalbmobil (Aalen+Gmünd+Ellwangen)', ['Ellwangen, ZOB'], 49.02671, 10.30825, 19],
  ['330', 'bus', 'Omnibusverkehr Franken', ['Bad Berneck', 'Bayreuth'], 49.98716, 11.63368, 24],
  ['331', 'bus', 'Kraus Reisen Gmbh', ['Röthenbach (Pegn) Bf 331', 'Altdorf Nahversorgungszentrum 331'], 49.44703, 11.31231, 91],
  ['490', 'bus', 'Verkehrsverbund Großraum Nürnberg', ['Amberg Bahnhof', 'Hirschau Marktplatz'], 49.49537, 11.87376, 116],
  ['490', 'bus', 'Gesellschaft zur Förderung des ÖPNV Landkreis', ['Charlottenthal', 'Schönsee, Rathaus'], 49.53301, 12.55953, 10],
  ['490', 'bus', 'Landkreis Neuburg-Schrobenhausen', ['Schrobenhausen Ehekirchen-Walda'], 48.62771, 11.04725, 1],
  ['5', 'tram', 'VerkehrsAG Nürnberg', ['Tiergarten', 'Christuskirche'], 49.44298, 11.10032, 1149],
  ['5', 'bus', 'DB RegioBus Bayern', ['Donauwörth Bahnhof', 'Bissingen Seniorenheim'], 48.70276, 10.72135, 37],
  ['ICE 12', 'longdistance', 'DB Fernverkehr AG', ['Berlin Hbf'], 49.90076, 10.89949, 1],
  ['RB16', 'regional', 'DB Regio AG Bayern', ['München Hbf', 'Nürnberg Hbf'], 49.10328, 10.99763, 153],
  ['RB16', 'bus', 'DB Regio AG Bayern', ['Bahnhof, Treuchtlingen', 'Bahnhof, Roth (Mittelfranken)'], 49.13429, 11.00186, 4],
];
/**
 * What api/search sends for these stops and lines, as a browser gets it. The
 * town of a stop is its name, or its name and its district: towns of one
 * name are towns apart.
 */
function listOf(stops, lines = []) {
  const towns = [];
  const numbers = new Map();
  const townOf = (town) => {
    if (!town) return -1;
    const [name, district = null] = [town].flat();
    if (!numbers.has(`${name}\n${district}`)) numbers.set(`${name}\n${district}`, towns.push({ name, district }) - 1);
    return numbers.get(`${name}\n${district}`);
  };
  const { list } = searchList(
    stops.map(([name, lat, lon, service, modes, town = null]) => ({ name, lat, lon, service, modes, town: townOf(town) })),
    lines.map(([name, mode, agency, to, lat, lon, service]) => ({ name, mode, agency, to, lat, lon, service })),
    MODES,
    towns,
  );
  return JSON.parse(JSON.stringify(list));
}
const DATA = listOf(STOPS, LINES);
// what the German page calls the modes
const MODE_NAMES = { subway: 'U-Bahn', tram: 'Tram', bus: 'Bus', suburban: 'S-Bahn', regional: 'Regionalzug', longdistance: 'Fernverkehr' };
const index = buildIndex(DATA, MODE_NAMES);
const names = (query, options) => search(index, query, options).map((stop) => stop.name);
// a line as "name mode"
const lines = (query, options) => searchLines(index, query, options).map((line) => `${line.name} ${line.mode}`);

test('what is typed is compared without case, accents and punctuation', () => {
  assert.equal(fold('Plärrer'), 'plarrer');
  assert.equal(fold('Weißenburg'), 'weissenburg');
  assert.deepEqual(wordsOf(' Nürnberg,  PLÄRRER (nürnberg) '), ['nurnberg', 'plarrer']);
  assert.deepEqual(wordsOf(' ,-/ '), []);
});

test('a stop is found by the beginnings of its words, in any order', () => {
  assert.deepEqual(names('plä nü'), ['Nürnberg Plärrer']);
  assert.deepEqual(names('nürnberg plärrer'), ['Nürnberg Plärrer']);
  assert.deepEqual(names('alte b2 buchdorf'), ['Buchdorf, Alte B2']);
  assert.deepEqual(names('fürth bay'), ['Fürth (Bay) Hbf']);
  // every word has to be found
  assert.deepEqual(names('plärrer fürth'), []);
  assert.deepEqual(names(''), []);
  assert.deepEqual(names(' , '), []);
});

test('a result is what the page needs to show the stop', () => {
  assert.deepEqual(search(index, 'hersbruck'), [{ name: 'Hersbruck Plärrer', lat: 49.50526, lon: 11.43553, modes: ['bus'] }]);
  assert.deepEqual(search(index, 'fürth hbf')[0].modes, ['subway', 'bus', 'suburban', 'regional']);
  assert.deepEqual(search(index, 'nürnberg', { limit: 0 }), []);
});

test('umlauts may be typed as they are, without their dots or as two letters', () => {
  for (const query of ['nürnberg rathaus', 'nurnberg rathaus', 'nuernberg rathaus', 'NÜRNBERG RATHAUS']) assert.deepEqual(names(query), ['Nürnberg Rathaus'], query);
  for (const query of ['weißenstadt', 'weissenstadt', 'Weissenst']) assert.deepEqual(names(query), ['Weißenstadt, Poststraße'], query);
});

test('abbreviations answer to what they stand for, and the other way round', () => {
  assert.deepEqual(names('hauptbahnhof'), ['Nürnberg Hbf', 'Fürth (Bay) Hbf']);
  assert.deepEqual(names('hbf fürth'), ['Fürth (Bay) Hbf']);
  assert.deepEqual(names('eibach bahnhof'), ['Nürnberg, Eibach Bf/Hafenstr.']);
  assert.deepEqual(names('ludwigstraße'), ['Bamberg, Bahnhof/Ludwigstr.']);
  assert.deepEqual(names('ludwigstr.'), ['Bamberg, Bahnhof/Ludwigstr.']);
  assert.deepEqual(names('hauptmann strasse'), ['Fürth G.-Hauptmann-Str.']);
  assert.deepEqual(names('poststr.'), ['Weißenstadt, Poststraße']);
  assert.deepEqual(names('berliner platz'), ['Erlangen Berliner Pl.']);
});

test('a stop that trains call at is a Bahnhof, whatever its name says', () => {
  assert.equal(names('erlangen bahnhof')[0], 'Erlangen');
  // the stations by their service, then the stops that are named after one
  assert.deepEqual(names('bahnhof'), ['Nürnberg Hbf', 'Fürth (Bay) Hbf', 'Erlangen', 'Bamberg, Bahnhof/Ludwigstr.', 'Nürnberg, Eibach Bf/Hafenstr.']);
});

test('words found at a beginning come before those found inside a word', () => {
  assert.deepEqual(names('markt'), ['Erlangen Neuer Markt / Rathaus', 'Nürnberg Hauptmarkt']);
  assert.deepEqual(names('feuer'), ['Erlangen Hauptfeuerwache']);
});

test('close spellings are found where nothing else is', () => {
  // ("feuer" is nearly the beginning of "Fürth", typed with two letters for the umlaut)
  assert.deepEqual(names('feuer'), ['Erlangen Hauptfeuerwache']);
  assert.deepEqual(names('plärer'), ['Nürnberg Plärrer', 'Hersbruck Plärrer']);
  assert.deepEqual(names('erlagen'), ['Erlangen', 'Erlangen Neuer Markt / Rathaus', 'Erlangen Hauptfeuerwache', 'Erlangen Berliner Pl.']);
  assert.deepEqual(names('nürnberg hauptmakt'), ['Nürnberg Hauptmarkt']);
  // two letters that changed places are one slip
  assert.deepEqual(names('rahtaus fürth'), ['Fürth Rathaus']);
  // two slips in a long word
  assert.deepEqual(names('hauptfeierwche'), ['Erlangen Hauptfeuerwache']);
  // too short to guess at, and the first letter has to be right
  assert.deepEqual(names('bax'), []);
  assert.deepEqual(names('blärrer'), []);
});

test('without a position the stop with more service comes first', () => {
  assert.deepEqual(names('rathaus'), ['Fürth Rathaus', 'Erlangen Neuer Markt / Rathaus', 'Nürnberg Rathaus']);
  assert.deepEqual(names('plärrer'), ['Nürnberg Plärrer', 'Hersbruck Plärrer']);
  assert.deepEqual(names('haupt'), ['Nürnberg Hbf', 'Fürth (Bay) Hbf', 'Nürnberg Hauptmarkt', 'Erlangen Hauptfeuerwache', 'Fürth G.-Hauptmann-Str.']);
  assert.deepEqual(names('nürnberg', { limit: 3 }), ['Nürnberg Hbf', 'Nürnberg Plärrer', 'Nürnberg Rathaus']);
});

test('with a position, service counts for less the further away a stop is', () => {
  const fuerth = { lat: 49.4771, lon: 10.9887 };
  const atHauptmarkt = { lat: 49.4539, lon: 11.0773 }; // 100 m from it
  const lorenzkirche = { lat: 49.4510, lon: 11.0780 }; // 400 m from the Hauptmarkt, 700 m from the Hbf
  const hersbruck = { lat: 49.5080, lon: 11.4320 };
  const erlangen = { lat: 49.5958, lon: 11.0019 };

  // the main station of the town one is in, then the larger one further off
  assert.deepEqual(names('haupt', { near: fuerth }).slice(0, 2), ['Fürth (Bay) Hbf', 'Nürnberg Hbf']);
  assert.ok(names('haupt', { near: fuerth }).indexOf('Nürnberg Hbf') < names('haupt', { near: fuerth }).indexOf('Nürnberg Hauptmarkt'));
  // a small stop comes first for whoever stands next to it …
  assert.deepEqual(names('haupt', { near: atHauptmarkt }).slice(0, 3), ['Nürnberg Hauptmarkt', 'Nürnberg Hbf', 'Fürth (Bay) Hbf']);
  // … and not from a few hundred metres away
  assert.deepEqual(names('haupt', { near: lorenzkirche }).slice(0, 3), ['Nürnberg Hbf', 'Nürnberg Hauptmarkt', 'Fürth (Bay) Hbf']);
  assert.deepEqual(names('plärrer', { near: hersbruck }), ['Hersbruck Plärrer', 'Nürnberg Plärrer']);
  assert.equal(names('rathaus', { near: fuerth })[0], 'Fürth Rathaus');
  assert.equal(names('rathaus', { near: atHauptmarkt })[0], 'Nürnberg Rathaus');
  assert.equal(names('rathaus', { near: erlangen })[0], 'Erlangen Neuer Markt / Rathaus');
  // how close a match is still comes first
  assert.deepEqual(names('markt', { near: atHauptmarkt }), ['Erlangen Neuer Markt / Rathaus', 'Nürnberg Hauptmarkt']);
});

test('without a position, what the map shows is near: what is in view first, then the nearer, at its scale (#154)', () => {
  // the map on Hersbruck or on Erlangen, a few kilometres across: the stop in view before the busier one of Nürnberg
  const onHersbruck = { lat: 49.508, lon: 11.432, km: 3 };
  const onErlangen = { lat: 49.595, lon: 11.003, km: 3 };
  assert.deepEqual(names('plärrer', { near: onHersbruck }), ['Hersbruck Plärrer', 'Nürnberg Plärrer']);
  assert.equal(names('rathaus', { near: onErlangen })[0], 'Erlangen Neuer Markt / Rathaus');
  // a line too: the 490 of the Oberpfalz with the map there
  assert.equal(searchLines(index, '490', { near: { lat: 49.52, lon: 12.5, km: 10 } })[0].agency, 'Gesellschaft zur Förderung des ÖPNV Landkreis');
  // all of Germany in view: the order of service, as without anything near
  const germany = { lat: 51.16, lon: 10.45, km: 450 };
  for (const query of ['plärrer', 'rathaus', 'haupt']) assert.deepEqual(names(query, { near: germany }), names(query), query);
  assert.deepEqual(searchLines(index, '490', { near: germany }), searchLines(index, '490'));
});

test('a line is found by the beginning of its name, spaces left out', () => {
  assert.deepEqual(lines('u1'), ['U1 subway']);
  assert.deepEqual(lines('U 1'), ['U1 subway']);
  assert.deepEqual(lines('ice12'), ['ICE 12 longdistance']);
  assert.deepEqual(lines('ice 1'), ['ICE 12 longdistance']);
  assert.deepEqual(lines('u'), ['U1 subway', 'U2 subway']);
  // the train before the bus that replaces it at times
  assert.deepEqual(lines('s 1'), ['S1 suburban', 'S1 bus']);
  assert.deepEqual(lines('rb16'), ['RB16 regional', 'RB16 bus']);
  // a number is not looked for inside a name, and a line not by what a stop is called
  assert.deepEqual(lines('1'), []);
  assert.deepEqual(lines('plärrer'), []);
  assert.deepEqual(lines('bahn'), []);
  assert.deepEqual(lines(''), []);
  assert.deepEqual(lines(' - '), []);
});

test('a line of exactly the name typed comes before those that only begin with it', () => {
  // 33 first, then by their trips
  assert.deepEqual(searchLines(index, '33', { limit: 5 }).map((line) => `${line.name} ${line.agency}`), [
    '33 Stadtverkehr Fürth', '331 Kraus Reisen Gmbh', '330 Omnibusverkehr Franken', '330 Ostalbmobil (Aalen+Gmünd+Ellwangen)',
  ]);
  // three at most unless more are asked for
  assert.deepEqual(lines('3'), ['33 bus', '331 bus', '330 bus']);
  assert.deepEqual(lines('5'), ['5 tram', '5 bus']);
  // "33" is not the U1
  assert.ok(!lines('33', { limit: 99 }).includes('U1 subway'));
});

test('a line is what the page needs to show it and to ask for its vehicles', () => {
  // (with the place of the line: an operator may run lines of a name in places apart, #152)
  assert.deepEqual(searchLines(index, 'u1'), [{ name: 'U1', mode: 'subway', agency: 'VerkehrsAG Nürnberg', to: ['Fürth Hardhöhe', 'Langwasser Süd'], at: [49.44428, 11.05986] }]);
});

test('the name of a mode in front narrows the lines down', () => {
  assert.deepEqual(lines('bus 33'), ['33 bus', '331 bus', '330 bus']);
  assert.deepEqual(lines('bus 331'), ['331 bus']);
  assert.deepEqual(lines('Bus 5'), ['5 bus']);
  assert.deepEqual(lines('tram 5'), ['5 tram']);
  assert.deepEqual(lines('bus s1'), ['S1 bus']);
  // the line called that before the one that has it for its number: the bus 16, if there were one, before the buses of the RB16
  assert.deepEqual(lines('bus 16'), ['RB16 bus']);
  assert.deepEqual(lines('bus 3'), ['33 bus', '331 bus', '330 bus']);
  // after the mode, the letter of the line may be left out
  assert.deepEqual(lines('u-bahn 1'), ['U1 subway']);
  assert.deepEqual(lines('U Bahn 2'), ['U2 subway']);
  assert.deepEqual(lines('s-bahn 1'), ['S1 suburban']);
  assert.deepEqual(lines('regionalzug 16'), ['RB16 regional']);
  // a mode alone is no line, and neither is a line the mode does not have
  assert.deepEqual(lines('bus'), []);
  assert.deepEqual(lines('tram 33'), []);
  // where no mode has a name, nothing in front is taken for one
  assert.deepEqual(searchLines(buildIndex(DATA), 'bus 33'), []);
  assert.deepEqual(searchLines(buildIndex(DATA), '33').map((line) => line.name), ['33', '331', '330']);
});

test('lines of one name are told apart, and the nearer one comes first', () => {
  const agencies = (options) => searchLines(index, '490', options).map((line) => line.agency);
  assert.deepEqual(agencies(), ['Verkehrsverbund Großraum Nürnberg', 'Gesellschaft zur Förderung des ÖPNV Landkreis', 'Landkreis Neuburg-Schrobenhausen']);
  // in Schönsee near the Czech border, and in Ehekirchen, where one bus a day is called that
  assert.equal(agencies({ near: { lat: 49.51, lon: 12.55 } })[0], 'Gesellschaft zur Förderung des ÖPNV Landkreis');
  assert.equal(agencies({ near: { lat: 48.63, lon: 11.05 } })[0], 'Landkreis Neuburg-Schrobenhausen');
  // in Donauwörth the bus 5 of that town, in Nürnberg the tram
  assert.deepEqual(lines('5', { near: { lat: 48.72, lon: 10.78 } }), ['5 bus', '5 tram']);
  assert.deepEqual(lines('5', { near: { lat: 49.4539, lon: 11.0773 } }), ['5 tram', '5 bus']);
  // the exact name still comes first: next to where the 331 runs, "33" is the 33
  assert.deepEqual(searchLines(index, '33', { near: { lat: 49.447, lon: 11.312 } }).map((line) => line.name), ['33', '331', '330']);
});

test('a single letter finds the words that begin with it, and what has it inside where those are too few', () => {
  assert.deepEqual(names('h', { limit: 3 }), ['Nürnberg Hbf', 'Fürth (Bay) Hbf', 'Nürnberg, Eibach Bf/Hafenstr.']);
  // seven have a word that begins with it; the eighth is the busiest of those that have it inside
  assert.deepEqual(names('h'), [
    'Nürnberg Hbf', 'Fürth (Bay) Hbf', 'Nürnberg, Eibach Bf/Hafenstr.', 'Nürnberg Hauptmarkt', 'Erlangen Hauptfeuerwache', 'Fürth G.-Hauptmann-Str.', 'Hersbruck Plärrer',
    'Fürth Rathaus',
  ]);
  // "b" is the beginning of "Bahnhof" too, which the stations are and "Bf" stands for
  assert.deepEqual(names('b'), [
    'Nürnberg Hbf', 'Fürth (Bay) Hbf', 'Erlangen', 'Bamberg, Bahnhof/Ludwigstr.', 'Nürnberg, Eibach Bf/Hafenstr.', 'Erlangen Berliner Pl.', 'Buchdorf, Alte B2',
    'Nürnberg Plärrer',
  ]);
  assert.deepEqual(names('e n'), [
    'Erlangen Neuer Markt / Rathaus', 'Nürnberg, Eibach Bf/Hafenstr.',
    'Nürnberg Hbf', 'Nürnberg Plärrer', 'Fürth (Bay) Hbf', 'Erlangen', 'Nürnberg Rathaus', 'Bamberg, Bahnhof/Ludwigstr.',
  ]);
});

test('what a name abbreviates may be typed in part, or be what a longer word typed has inside', () => {
  assert.deepEqual(names('hauptb'), ['Nürnberg Hbf', 'Fürth (Bay) Hbf']);
  assert.deepEqual(names('bahn'), ['Nürnberg Hbf', 'Fürth (Bay) Hbf', 'Erlangen', 'Bamberg, Bahnhof/Ludwigstr.', 'Nürnberg, Eibach Bf/Hafenstr.']);
  assert.deepEqual(names('platz'), ['Erlangen Berliner Pl.']);
  assert.deepEqual(names('pl'), ['Nürnberg Plärrer', 'Erlangen Berliner Pl.', 'Hersbruck Plärrer']);
  // the "Str." that is a word of its own before the names that end in it
  for (const typed of ['strasse', 'stras']) assert.deepEqual(names(typed), ['Fürth G.-Hauptmann-Str.', 'Bamberg, Bahnhof/Ludwigstr.', 'Nürnberg, Eibach Bf/Hafenstr.', 'Weißenstadt, Poststraße'], typed);
  for (const typed of ['tras', 'asse']) assert.deepEqual(names(typed), ['Bamberg, Bahnhof/Ludwigstr.', 'Nürnberg, Eibach Bf/Hafenstr.', 'Fürth G.-Hauptmann-Str.', 'Weißenstadt, Poststraße'], typed);
  assert.deepEqual(names('fue'), ['Fürth (Bay) Hbf', 'Fürth Rathaus', 'Fürth G.-Hauptmann-Str.']);
  assert.deepEqual(names('nuernb', { limit: 2 }), ['Nürnberg Hbf', 'Nürnberg Plärrer']);
});

test('what a name abbreviates is found by a close spelling too', () => {
  assert.deepEqual(names('bahnhov'), ['Nürnberg Hbf', 'Fürth (Bay) Hbf', 'Erlangen', 'Bamberg, Bahnhof/Ludwigstr.', 'Nürnberg, Eibach Bf/Hafenstr.']);
  assert.deepEqual(names('hauptbanhof'), ['Nürnberg Hbf', 'Fürth (Bay) Hbf']);
  assert.deepEqual(names('strase'), ['Fürth G.-Hauptmann-Str.']);
  assert.deepEqual(names('plaz'), ['Nürnberg Plärrer', 'Erlangen Berliner Pl.', 'Hersbruck Plärrer']);
});

test('a search finds the same whatever was searched for before it', () => {
  // (what the longest word found is kept, for the search that follows when the next word is typed)
  const TYPED = [
    'nürnberg h', 'nürnberg ha', 'nürnberg r', 'nürnberg', 'h', 'ha', 'h', 'b', 'bahnhof', 'bahnhov', 'bahnhof',
    'erlagen', 'erlagen h', 'erlagen haupt', 'erlagen', 'erlangen', 'erlangen h', 'plärer', 'plärrer', 'plärer h', 'nürnberg hauptmakt', 'nürnberg hauptmarkt',
  ];
  for (const typed of [...TYPED, ...TYPED.toReversed()]) assert.deepEqual(names(typed), search(buildIndex(DATA), typed).map((stop) => stop.name), typed);
  assert.deepEqual(names('nürnberg h'), ['Nürnberg Hbf', 'Nürnberg, Eibach Bf/Hafenstr.', 'Nürnberg Hauptmarkt', 'Nürnberg Rathaus']);
  assert.deepEqual(names('erlagen h'), ['Erlangen', 'Erlangen Neuer Markt / Rathaus', 'Erlangen Hauptfeuerwache']);
  assert.deepEqual(names('erlagen haupt'), ['Erlangen Hauptfeuerwache']);
});

test('among tens of thousands of stops with a word in common, the other words are found as among a few', () => {
  // The ways of one town, more of them than the search looks at one by one
  // and each with more service than the one before, its station, and a way elsewhere.
  const WAYS = 31_000;
  const many = Array.from({ length: WAYS }, (_, n) => [`Musterstadt, Weg ${n}`, 50 + n / 1e4, 10, n + 1, ['bus']]);
  const town = buildIndex(listOf([...many, ['Musterstadt', 49.9, 10, 99999, ['bus', 'regional']], ['Anderswo, Weg 471', 51, 11, 5, ['bus']]]));
  const found = (query, options) => search(town, query, options).map((stop) => stop.name);
  /** The busiest eight of the ways whose number passes. */
  const ways = (passes) => Array.from({ length: WAYS }, (_, n) => WAYS - 1 - n).filter((n) => passes(String(n))).slice(0, 8).map((n) => `Musterstadt, Weg ${n}`);
  // the way of that number, then the ones that have it inside theirs
  assert.deepEqual(found('musterstadt weg 4711'), ['Musterstadt, Weg 4711', 'Musterstadt, Weg 24711', 'Musterstadt, Weg 14711']);
  assert.deepEqual(found('weg 471 musterstadt'), ways((number) => number.startsWith('471')));
  assert.deepEqual(found('musterstadt', { limit: 3 }), ['Musterstadt', 'Musterstadt, Weg 30999', 'Musterstadt, Weg 30998']);
  assert.deepEqual(found('musterstadt bahnhof'), ['Musterstadt']);
  assert.deepEqual(found('musterstadt bahnhov'), ['Musterstadt']);
  // A slip in the word they all have: a match is as close as its worst word,
  // so the numbers with 47 inside are among those that begin with it. A word
  // too short for a slip has to be right.
  assert.deepEqual(found('mustrestadt weg 47'), ways((number) => number.includes('47')));
  assert.deepEqual(found('mustrestadt wge 47'), []);
  assert.deepEqual(found('anderswo weg'), ['Anderswo, Weg 471']);
  assert.deepEqual(found('weg 471', { near: { lat: 51, lon: 11 }, limit: 1 }), ['Anderswo, Weg 471']);
  // the place of each is the one it was listed with
  assert.deepEqual(search(town, 'musterstadt weg 4711', { limit: 1 }), [{ name: 'Musterstadt, Weg 4711', lat: 50.4711, lon: 10, modes: ['bus'] }]);
});

test('names are compared as they are written, whatever the letters', () => {
  const odd = buildIndex(listOf([
    ['Łódź Fabryczna', 51.77, 19.47, 9, ['regional']],
    ['Świnoujście Centrum', 53.91, 14.24, 8, ['regional']],
    ['Århus H', 56.15, 10.2, 7, ['regional']],
    ['Straße der Jugend/Ecke Weg', 51.76, 14.33, 6, ['tram']],
    ['Zoo (Tiergarten) – Eingang "Süd"', 49.45, 11.14, 5, ['bus']],
    ['', 49, 11, 4, ['bus']],
    ['Ostbahnhof', 52.51, 13.43, 3, ['suburban']],
  ]));
  const found = (query) => search(odd, query).map((stop) => stop.name);
  assert.deepEqual(found('łódź'), ['Łódź Fabryczna']);
  assert.deepEqual(found('swinoujscie'), ['Świnoujście Centrum']);
  assert.deepEqual(found('arhus'), ['Århus H']);
  assert.deepEqual(found('ecke strasse'), ['Straße der Jugend/Ecke Weg']);
  assert.deepEqual(found('sued eingang zoo'), ['Zoo (Tiergarten) – Eingang "Süd"']);
  assert.deepEqual(found('tiergarten)'), ['Zoo (Tiergarten) – Eingang "Süd"']);
  assert.deepEqual(found('bahnhof'), ['Łódź Fabryczna', 'Świnoujście Centrum', 'Århus H', 'Ostbahnhof']);
  assert.deepEqual(search(buildIndex(listOf([])), 'bahnhof'), []);
});

test('an abbreviation that is typed finds the word it stands for, however a name writes it', () => {
  const stations = buildIndex(listOf([
    ['Kiel Hauptbahnhof', 54.3148, 10.1319, 900, ['bus']],
    ['Kiel Hbf', 54.3145, 10.1316, 800, ['regional', 'longdistance']],
    ['S+U Alexanderplatz Bhf (Berlin)', 52.5215, 13.4113, 700, ['subway', 'suburban']],
    ['Hauptbf (Arnulf-Klett-Platz)', 48.7838, 9.1806, 600, ['subway']],
    ['Kiel Bahnhofstraße', 54.32, 10.14, 500, ['bus']],
    ['Kiel Busbahnhof', 54.313, 10.13, 400, ['bus']],
    ['Kiel Rathaus', 54.3227, 10.1326, 300, ['bus']],
    ['Balingen Bf', 48.2767, 8.8551, 200, ['bus']],
  ]));
  const found = (query) => search(stations, query).map((stop) => stop.name);
  // the main stations, whether typed short or long and whichever of the three ways they are written
  for (const typed of ['hbf', 'hauptbahnhof', 'hauptbf', 'hauptb']) assert.deepEqual(found(typed), ['Kiel Hauptbahnhof', 'Kiel Hbf', 'Hauptbf (Arnulf-Klett-Platz)'], typed);
  assert.deepEqual(found('kiel hbf'), ['Kiel Hauptbahnhof', 'Kiel Hbf']);
  // The stations: where trains call and what is called one, in any of its
  // forms. After them the names that have the word inside.
  for (const typed of ['bf', 'bhf', 'bahnhof']) {
    assert.deepEqual(found(typed), [
      'Kiel Hbf', 'S+U Alexanderplatz Bhf (Berlin)', 'Kiel Bahnhofstraße', 'Balingen Bf',
      'Kiel Hauptbahnhof', 'Hauptbf (Arnulf-Klett-Platz)', 'Kiel Busbahnhof',
    ], typed);
  }
  for (const typed of ['alexanderplatz bahnhof', 'alexanderplatz bf', 'alexanderplatz bhf']) assert.deepEqual(found(typed), ['S+U Alexanderplatz Bhf (Berlin)'], typed);
  for (const typed of ['balingen bahnhof', 'balingen bhf', 'balingen bf']) assert.deepEqual(found(typed), ['Balingen Bf'], typed);
  // an abbreviation that is not typed to its end is the beginning of a word like any other
  assert.deepEqual(found('hb'), ['Kiel Hbf']);
  // (and "str" is the beginning of "strasse" as it is)
  assert.deepEqual(found('kiel bahnhofstr'), ['Kiel Bahnhofstraße']);
});

// [name, lat, lon, service, modes, town]: stops of all of Germany, of which many do not say their town
const WITH_TOWNS = [
  ['Sendlinger Tor', 48.1335, 11.5668, 17466, ['subway', 'tram'], 'München'],
  ['Marienplatz', 48.13725, 11.57542, 8903, ['subway', 'suburban'], 'München'],
  ['München Hbf', 48.1403, 11.5584, 4629, ['suburban', 'regional', 'longdistance'], 'München'],
  ['Marienplatz (Theatinerstraße)', 48.1389, 11.5767, 2816, ['tram'], 'München'],
  ['Frankfurt (Main) Weser-/Münchener Straße', 50.1071, 8.668, 2766, ['tram'], 'Frankfurt am Main'],
  ['Marienplatz', 48.7709, 9.1728, 2552, ['subway'], 'Stuttgart'],
  ['Schwerin Marienplatz', 53.6288, 11.4127, 1286, ['tram', 'bus'], 'Schwerin'],
  ['Frankfurt (Main) Hauptwache', 50.1136, 8.679, 9000, ['subway', 'suburban'], 'Frankfurt am Main'],
  ['D-Steinstraße U', 51.2196, 6.7838, 10425, ['subway'], 'Düsseldorf'],
  ['Tennenlohe Kirche', 49.5488, 11.0288, 600, ['bus'], 'Erlangen'],
  ['Erlangen Arcaden', 49.5958, 11.0019, 3000, ['bus'], 'Erlangen'],
  ['Bahnhofstraße', 49.5021, 10.4172, 400, ['bus'], 'Bad Windsheim'],
  ['Bad Windsheim Bahnhof', 49.5033, 10.4142, 300, ['regional', 'bus'], 'Bad Windsheim'],
  ['Nürnberger Straße', 49.4407, 11.1063, 200, ['bus'], 'Nürnberg'],
  ['Hof Hbf', 50.3082, 11.9226, 900, ['regional'], 'Hof'],
  ['Hofer Straße', 50.3233, 11.9105, 150, ['bus'], 'Hof'],
  ['Amsterdam Centraal', 52.3791, 4.9003, 100, ['longdistance']],
];
const germany = buildIndex(listOf(WITH_TOWNS));
/** What a search finds, each as its name and, where the result has one, its town. */
const inTowns = (query, options) => search(germany, query, options).map((stop) => (stop.town ? `${stop.name} · ${stop.town}` : stop.name));

test('a stop is found by its town, whether its name says it or not', () => {
  assert.deepEqual(inTowns('münchen marienplatz'), ['Marienplatz · München', 'Marienplatz (Theatinerstraße) · München']);
  assert.deepEqual(inTowns('marienplatz münchen'), ['Marienplatz · München', 'Marienplatz (Theatinerstraße) · München']);
  assert.deepEqual(inTowns('stuttgart marienplatz'), ['Marienplatz · Stuttgart']);
  assert.deepEqual(inTowns('düsseldorf stein'), ['D-Steinstraße U · Düsseldorf']);
  assert.deepEqual(inTowns('erlangen kirche'), ['Tennenlohe Kirche · Erlangen']);
  // The town alone: its stops by their service, and with them the stops
  // elsewhere that have the word in their name.
  assert.deepEqual(inTowns('münchen'), ['Sendlinger Tor · München', 'Marienplatz · München', 'München Hbf', 'Marienplatz (Theatinerstraße) · München', 'Frankfurt (Main) Weser-/Münchener Straße']);
  // any word of a town, as of a name
  assert.deepEqual(inTowns('main hauptwache'), ['Frankfurt (Main) Hauptwache']);
  assert.deepEqual(inTowns('windsheim bahn'), ['Bahnhofstraße · Bad Windsheim', 'Bad Windsheim Bahnhof']);
  // a stop without a town is found by its name as before
  assert.deepEqual(inTowns('amsterdam'), ['Amsterdam Centraal']);
  assert.deepEqual(inTowns('amsterdam münchen'), []);
});

test('a town may be typed as a name may: without umlauts, in part, inside a word and with a slip', () => {
  for (const typed of ['muenchen marienpl', 'munchen marienpl', 'münch marienpl', 'MÜNCHEN, Marienpl.']) assert.deepEqual(inTowns(typed), ['Marienplatz · München', 'Marienplatz (Theatinerstraße) · München'], typed);
  // inside the town: after what begins with the word
  assert.deepEqual(inTowns('dorf'), ['D-Steinstraße U · Düsseldorf']);
  assert.deepEqual(inTowns('gart marienplatz'), ['Marienplatz · Stuttgart']);
  // a slip in the town, where nothing is found without one
  assert.deepEqual(inTowns('münchn marienplatz'), ['Marienplatz · München', 'Marienplatz (Theatinerstraße) · München']);
  assert.deepEqual(inTowns('stutgart'), ['Marienplatz · Stuttgart']);
  assert.deepEqual(inTowns('düsseldrof steinstr'), ['D-Steinstraße U · Düsseldorf']);
  // (a town does not answer to what a name abbreviates: no stop of Bad Windsheim is found by "platz" for a "Pl.")
  assert.deepEqual(inTowns('windsheim platz'), []);
});

test('a result has its town where its name does not say it', () => {
  assert.deepEqual(search(germany, 'sendlinger'), [{ name: 'Sendlinger Tor', lat: 48.1335, lon: 11.5668, modes: ['subway', 'tram'], town: 'München' }]);
  // said by the name: by a word that is the town, or its main word
  assert.deepEqual(search(germany, 'münchen hbf'), [{ name: 'München Hbf', lat: 48.1403, lon: 11.5584, modes: ['suburban', 'regional', 'longdistance'] }]);
  assert.deepEqual(inTowns('hauptwache'), ['Frankfurt (Main) Hauptwache']);
  assert.deepEqual(inTowns('arcaden'), ['Erlangen Arcaden']);
  assert.deepEqual(inTowns('bad windsheim'), ['Bahnhofstraße · Bad Windsheim', 'Bad Windsheim Bahnhof']);
  assert.deepEqual(inTowns('weser'), ['Frankfurt (Main) Weser-/Münchener Straße']);
  // a word that only begins like the town does not say it, nor does one that a short town begins
  assert.deepEqual(inTowns('nürnberger'), ['Nürnberger Straße · Nürnberg']);
  assert.deepEqual(inTowns('hof', { limit: 2 }), ['Hof Hbf', 'Hofer Straße · Hof']);
  assert.deepEqual(inTowns('marienplatz'), ['Marienplatz · München', 'Marienplatz (Theatinerstraße) · München', 'Marienplatz · Stuttgart', 'Schwerin Marienplatz']);
  assert.deepEqual(inTowns('centraal'), ['Amsterdam Centraal']);
});

test('with towns, a search finds the same whatever was searched for before it', () => {
  const TYPED = ['münchen', 'münchen m', 'münchen marienplatz', 'münchn marienplatz', 'münchn', 'marienplatz', 'stuttgart marienplatz', 'm', 'mü', 'düsseldrof steinstr', 'düsseldorf', 'erlangen', 'erlangen k'];
  for (const typed of [...TYPED, ...TYPED.toReversed()]) assert.deepEqual(inTowns(typed), search(buildIndex(listOf(WITH_TOWNS)), typed).map((stop) => (stop.town ? `${stop.name} · ${stop.town}` : stop.name)), typed);
});

// Besides those: towns of one name, in two districts, and a busy town whose name begins with that of another
const TWINS = [
  ...WITH_TOWNS,
  ['Neuenkirchen, Realschule', 52.24, 7.375, 202, ['bus'], ['Neuenkirchen', 'Kreis Steinfurt']],
  ['Neuenkirchen, Rheiner Str.', 52.247, 7.375, 182, ['bus'], ['Neuenkirchen', 'Kreis Steinfurt']],
  ['Neuenkirchen(b Bramsche) Kirche', 52.418, 7.838, 191, ['bus'], ['Neuenkirchen', 'Landkreis Osnabrück']],
  ['Hofheim (Taunus) Bahnhof', 50.0844, 8.4449, 5000, ['suburban'], 'Hofheim am Taunus'],
];
const twins = buildIndex(listOf(TWINS));
/** The towns found, each as its name and, where the result has one, its district. */
const towns = (query, options) => searchTowns(twins, query, options).map((town) => (town.district ? `${town.name} · ${town.district}` : town.name));

test('a town is found by what each of the words of its name begins with, as a stop is (#24)', () => {
  assert.deepEqual(towns('münchen'), ['München']);
  // without umlauts, in part, any word of its name, in any order
  for (const typed of ['muenchen', 'munch', 'MÜNCHEN']) assert.deepEqual(towns(typed), ['München'], typed);
  assert.deepEqual(towns('main'), ['Frankfurt am Main']);
  assert.deepEqual(towns('main frank'), ['Frankfurt am Main']);
  assert.deepEqual(towns('bad wind'), ['Bad Windsheim']);
  // not by a word inside one, not with a slip, not before three letters, and not by a word that is not in its name
  assert.deepEqual(towns('dorf'), []);
  assert.deepEqual(towns('stutgart'), []);
  assert.deepEqual(towns('mü'), []);
  assert.deepEqual(towns('münchen marienplatz'), []);
  assert.deepEqual(towns(''), []);
});

test('a town of exactly that name comes first, then the busier and nearer ones, as many as are asked for', () => {
  // Hof before the busier Hofheim
  assert.deepEqual(towns('hof'), ['Hof', 'Hofheim am Taunus']);
  assert.deepEqual(towns('hof', { limit: 1 }), ['Hof']);
  assert.deepEqual(towns('hof', { limit: 0 }), []);
  // towns of one name, each with its district: the busier one first, or the nearer one
  assert.deepEqual(towns('neuenkirchen'), ['Neuenkirchen · Kreis Steinfurt', 'Neuenkirchen · Landkreis Osnabrück']);
  assert.deepEqual(towns('neuenkirchen', { near: { lat: 52.42, lon: 7.84 } }), ['Neuenkirchen · Landkreis Osnabrück', 'Neuenkirchen · Kreis Steinfurt']);
  assert.deepEqual(towns('neuenkirchen', { near: { lat: 52.42, lon: 7.84, km: 5 } }), ['Neuenkirchen · Landkreis Osnabrück', 'Neuenkirchen · Kreis Steinfurt']);
});

test('a town found has the rectangle around its stations, to be shown in', () => {
  // [south, west, north, east] of the four stations of München
  assert.deepEqual(searchTowns(twins, 'münchen'), [{ name: 'München', box: [48.1335, 11.5584, 48.1403, 11.5767] }]);
  // one with a single station: a rectangle of no size
  assert.deepEqual(searchTowns(twins, 'schwerin')[0].box, [53.6288, 11.4127, 53.6288, 11.4127]);
  // a list without towns, as without OpenStreetMap extracts
  assert.deepEqual(searchTowns(index, 'nürnberg'), []);
});

// Favourites (#245): as the page keeps them, by name and place, and where they are in the list
const keptStops = (...wanted) => wanted.map((name) => {
  const [, lat, lon] = STOPS.find(([own]) => own === name);
  return { name, lat, lon };
});
const keptLine = (name, agency) => {
  const [, mode, , , lat, lon] = LINES.find(([own, , own2]) => own === name && own2 === agency);
  return { name, mode, agency, lat, lon };
};
const favourites = (...wanted) => favouritesIn(index, { stops: keptStops(...wanted) }).stops;

test('a favourite is the stop of its name nearest its place, as the list has it now, and the line of its name, mode and operator (#245)', () => {
  const found = favouritesIn(index, {
    stops: [
      // (a new timetable may have moved it a little)
      { name: 'Nürnberg Plärrer', lat: 49.4485, lon: 11.0652 },
      { name: 'Hersbruck Plärrer', lat: 49.50526, lon: 11.43553 },
      // (the same once more, and one of the name 2 km away, which is another)
      { name: 'Nürnberg Plärrer', lat: 49.44809, lon: 11.0648 },
      { name: 'Nürnberg Plärrer', lat: 49.466, lon: 11.0648 },
      // (one the timetable does not have any more)
      { name: 'Nürnberg Westring', lat: 49.46, lon: 11.05 },
    ],
    lines: [
      keptLine('490', 'Landkreis Neuburg-Schrobenhausen'),
      // (the U1 of Nuremberg kept in Munich: not this one)
      { name: 'U1', mode: 'subway', agency: 'VerkehrsAG Nürnberg', lat: 48.14, lon: 11.56 },
      { name: '5', mode: 'bus', agency: 'VerkehrsAG Nürnberg', lat: 49.44298, lon: 11.10032 },
    ],
  });
  assert.deepEqual(search(index, '', { favourites: found.stops }).map((stop) => stop.name), ['Nürnberg Plärrer', 'Hersbruck Plärrer']);
  assert.deepEqual(searchLines(index, '', { favourites: found.lines }).map((line) => `${line.name} ${line.agency}`), ['490 Landkreis Neuburg-Schrobenhausen']);
  assert.deepEqual(favouritesIn(index), { stops: [], lines: [], routes: [] });
  // (a route by its two ends, one of them being where the visitor is; one without a stop the timetable has is not listed, #476)
  const [plaerrer, hersbruck] = keptStops('Nürnberg Plärrer', 'Hersbruck Plärrer');
  const gone = { name: 'Nürnberg Westring', lat: 49.46, lon: 11.05 };
  const { stops: [i, j] } = favouritesIn(index, { stops: [plaerrer, hersbruck] });
  assert.deepEqual(favouritesIn(index, { routes: [{ from: plaerrer, to: hersbruck }, { from: null, to: { ...plaerrer, lat: 49.4485 } }, { from: gone, to: plaerrer }, { from: null, to: gone }] }).routes, [{ from: i, to: j }, { from: null, to: i }]);
});

test('a line kept as the kind the timetable data gives it is the bus the page shows it as (#358)', () => {
  // (bus 65, which the timetable data gives as a tram, kept as "Tram 65" before the page showed it as a bus)
  const { list } = searchList([], [
    { name: '65', mode: 'bus', agency: 'VerkehrsAG Nürnberg', to: ['Röthenbach'], lat: 49.44137, lon: 11.08937, service: 425, listed: ['tram'] },
    { name: '65', mode: 'bus', agency: 'Stadtwerke Erlangen', to: ['Erlangen'], lat: 49.6, lon: 11.0, service: 20 },
  ], MODES);
  const sent = JSON.parse(JSON.stringify(list));
  assert.deepEqual(sent.lines.listed, { 1: [MODES.indexOf('tram')] });
  const own = buildIndex(sent, MODE_NAMES);
  const kept = { name: '65', mode: 'tram', agency: 'VerkehrsAG Nürnberg', lat: 49.44137, lon: 11.08937 };
  assert.deepEqual(favouritesIn(own, { lines: [kept] }).lines, [1]);
  assert.deepEqual(searchLines(own, '', { favourites: [1] }).map((line) => [line.name, line.mode, line.favourite]), [['65', 'bus', true]]);
  // (not as a U-Bahn, and not the other operator's)
  assert.deepEqual(favouritesIn(own, { lines: [{ ...kept, mode: 'subway' }] }).lines, []);
  // (a list without such a line has no `listed`)
  assert.equal('listed' in DATA.lines, false);
});

test('a long-distance bus is found as a bus too, typed or kept so, as the timetable data gives it as one', () => {
  const { list } = searchList([], [
    { name: '084', mode: 'coach', agency: 'Fernbusse', to: ['Prag'], lat: 49.45, lon: 11.08, service: 6, listed: ['bus'] },
    { name: '084', mode: 'tram', agency: 'Stadtwerke', to: ['Markt'], lat: 49.45, lon: 11.08, service: 60 },
    { name: 'N084', mode: 'bus', agency: 'Stadtwerke', to: ['Markt'], lat: 49.45, lon: 11.08, service: 30, listed: ['tram'] },
  ], MODES);
  const own = buildIndex(JSON.parse(JSON.stringify(list)), { ...MODE_NAMES, coach: 'Fernbus' });
  const found = (query) => searchLines(own, query).map((line) => `${line.mode} ${line.name}`);
  assert.deepEqual([found('bus 084'), found('fernbus 084'), found('084').length], [['coach 084', 'bus N084'], ['coach 084'], 2]);
  // (but not a bus as a tram where the data gives it as one: nobody looks for it so)
  assert.deepEqual(found('tram 084'), ['tram 084']);
  const { lines: [kept] } = favouritesIn(own, { lines: [{ name: '084', mode: 'bus', agency: 'Fernbusse', lat: 49.45, lon: 11.08 }] });
  assert.equal(own.lines.mode[kept], 'coach');
});

test('a stop keeps every kind that calls there, also the last of them', () => {
  const { list } = searchList([{ name: 'Talstation', lat: 47.4, lon: 11, modes: ['bus', 'coach', 'ferry', 'cable', 'other'], service: 9 }], [], MODES);
  assert.deepEqual(search(buildIndex(JSON.parse(JSON.stringify(list))), 'talstation')[0].modes, ['bus', 'coach', 'ferry', 'cable', 'other']);
});

test('with nothing typed, the favourites are what is listed, in the order they were marked (#245)', () => {
  const marked = favourites('Hersbruck Plärrer', 'Nürnberg Hbf');
  assert.deepEqual(search(index, '', { favourites: marked }).map((stop) => [stop.name, stop.favourite]), [['Hersbruck Plärrer', true], ['Nürnberg Hbf', true]]);
  assert.deepEqual(search(index, ' , ', { favourites: marked }).length, 2);
  // with what the map shows, those on it first, then the others, each in the order they were marked (#257)
  assert.deepEqual(search(index, '', { favourites: marked, view: [49.4, 11.0, 49.5, 11.1] }).map((stop) => stop.name), ['Nürnberg Hbf', 'Hersbruck Plärrer']);
  assert.deepEqual(search(index, '', { favourites: marked, view: [49.4, 11.3, 49.6, 11.5] }).map((stop) => stop.name), ['Hersbruck Plärrer', 'Nürnberg Hbf']);
  // (none where no stops are wanted, as where a stop is added to a board no lines are)
  assert.deepEqual(search(index, '', { favourites: marked, limit: 0 }), []);
  const line = favouritesIn(index, { lines: [keptLine('U1', 'VerkehrsAG Nürnberg')] }).lines;
  assert.deepEqual(searchLines(index, '', { favourites: line }), [{ name: 'U1', mode: 'subway', agency: 'VerkehrsAG Nürnberg', to: ['Fürth Hardhöhe', 'Langwasser Süd'], at: [49.44428, 11.05986], favourite: true }]);
  assert.deepEqual(searchLines(index, '', { favourites: line, limit: 0 }), []);
  assert.deepEqual(names(''), []);
});

test('to go to, the stop one starts from is left out, as a favourite too, and another takes its place in the list; those close by stay (#430, #445)', () => {
  const start = (name) => { const [{ lat, lon }] = search(index, name); return { name, lat, lon }; };
  const from = start('Nürnberg Plärrer');
  const found = (query, more) => search(index, query, more).map((stop) => stop.name);
  assert.equal(found('plärrer')[0], 'Nürnberg Plärrer');
  assert.deepEqual(found('plärrer', { from }), found('plärrer').filter((name) => name !== 'Nürnberg Plärrer'));
  // (as many as asked for, where there are)
  assert.equal(found('nürnberg', { limit: 3, from }).length, 3);
  assert.ok(!found('nürnberg', { limit: 30, from }).includes('Nürnberg Plärrer'));
  // (the favourites, with nothing typed and among what matches)
  const { stops: favourites } = favouritesIn(index, { stops: [{ name: 'Nürnberg Plärrer', lat: 49.44809, lon: 11.0648 }, { name: 'Hersbruck Plärrer', lat: 49.50526, lon: 11.43553 }] });
  assert.deepEqual(found('', { favourites, from }), ['Hersbruck Plärrer']);
  assert.deepEqual(found('plärrer', { favourites, from })[0], 'Hersbruck Plärrer');
  // (one stop on, 200 m away: a ride for those who do not want to walk; and another stop of the start's own name, further off than one stop reaches)
  const near = buildIndex(listOf([
    ['Kerkrade', 50.86, 6.07, 100, ['tram']],
    ['Kerkrade Mitte', 50.8618, 6.07, 90, ['tram']],
    ['Kerkrade', 50.9, 6.1, 10, ['bus']],
  ]));
  const at = { name: 'Kerkrade', lat: 50.86, lon: 6.07 };
  assert.deepEqual(search(near, 'kerk', { from: at }).map(({ name, lat }) => [name, lat]), [['Kerkrade Mitte', 50.8618], ['Kerkrade', 50.9]]);
  // (the start as another timetable had it, a little aside)
  assert.deepEqual(search(near, 'kerk', { from: { ...at, lat: 50.8605 } }).map(({ lat }) => lat), [50.8618, 50.9]);
  // (one that is not in the list at all leaves none out)
  assert.equal(search(near, 'kerk', { from: { ...at, name: 'Vaals' } }).length, 3);
});

test('to go to, the station of a town comes first once the town is typed in full, though others there have more service (#430)', () => {
  const small = buildIndex(listOf([
    // (whose own town may not be known)
    ['Erlangen', 49.59589, 11.00201, 100, ['regional']],
    ['Erlangen Arcaden', 49.594, 11.0035, 900, ['bus'], 'Erlangen'],
    ['Rathaus', 49.8, 11.3, 10, ['bus'], 'Ried'],
    ['Nürnberg Rathaus', 49.455, 11.077, 500, ['bus'], 'Nürnberg'],
    // (a big town: its trams and buses run far more often than its trains)
    ['Ostbahnhof', 48.127, 11.604, 3000, ['subway', 'longdistance'], 'München'],
    ['Hauptbahnhof (U, Tram)', 48.14, 11.561, 5000, ['subway', 'tram', 'suburban'], 'München'],
    ['München Hbf', 48.1402, 11.5583, 400, ['regional', 'longdistance']],
    ...Array.from({ length: 30 }, (_, k) => [`Platz ${k}`, 48.1 + k / 1000, 11.5, 2000 - k, ['tram'], 'München']),
  ]));
  const found = (query, more) => search(small, query, more).map((stop) => stop.name);
  const from = { name: 'Nürnberg Plärrer', lat: 49.44809, lon: 11.0648 };
  assert.deepEqual(found('Erlangen', { from }), ['Erlangen', 'Erlangen Arcaden']);
  assert.deepEqual(found(' erlangen ', { from })[0], 'Erlangen');
  // (not yet while it is typed, nor in the search for anything, where the town itself is found; nor a name that is no town's)
  assert.deepEqual(found('erlang', { from })[0], 'Erlangen Arcaden');
  assert.deepEqual(found('Erlangen')[0], 'Erlangen Arcaden');
  assert.deepEqual(found('Rathaus', { from })[0], 'Nürnberg Rathaus');
  // (a station whose town the list does not know, as one beyond the area's own towns)
  const beyond = buildIndex(listOf([['Bamberg', 49.9, 10.9, 90, ['regional']], ['Nürnberg Bamberger Str.', 49.47, 11.05, 900, ['bus'], 'Nürnberg'], ['Bamberg ZOB', 49.89, 10.89, 500, ['bus']]]));
  assert.deepEqual(search(beyond, 'Bamberg', { from }).map((stop) => stop.name)[0], 'Bamberg');
  // (its main station, where the trains go far before where they do not, then the others with long-distance trains, then the rest as ever)
  assert.deepEqual(found('münchen', { from }).slice(0, 4), ['München Hbf', 'Hauptbahnhof (U, Tram)', 'Ostbahnhof', 'Platz 0']);
  assert.equal(found('münchen', { from }).length, 8);
  assert.ok(!found('münchen').includes('München Hbf'));
  // (a place of the name without its umlaut is another)
  const two = buildIndex(listOf([['Furth', 48.03, 11.6, 90, ['suburban'], 'Oberhaching'], ['Fürth (Bay) Hbf', 49.4697, 10.9897, 80, ['regional'], 'Fürth']]));
  assert.deepEqual(search(two, 'Fürth', { from }).map((stop) => stop.name), ['Fürth (Bay) Hbf', 'Furth']);
  // (more words than the town: what they ask for)
  assert.deepEqual(found('münchen ostbahnhof', { from }), ['Ostbahnhof']);
});

test('a favourite that matches comes first among the stops, the others after it in their order (#245)', () => {
  const before = names('nürnberg', { limit: 4 });
  assert.notEqual(before[0], 'Nürnberg Hauptmarkt');
  const after = search(index, 'nürnberg', { limit: 4, favourites: favourites('Nürnberg Hauptmarkt', 'Erlangen') });
  assert.deepEqual(after.map((stop) => stop.name), ['Nürnberg Hauptmarkt', ...before.filter((name) => name !== 'Nürnberg Hauptmarkt')].slice(0, 4));
  assert.deepEqual(after.map((stop) => stop.favourite ?? false), [true, false, false, false]);
  // (a favourite that does not match is not listed)
  assert.ok(!after.some((stop) => stop.name === 'Erlangen'));
  // (all favourites that match, even more than are asked for, among them in the order of the search)
  assert.deepEqual(names('nürnberg', { limit: 1, favourites: favourites('Nürnberg Hauptmarkt', 'Nürnberg Rathaus') }), ['Nürnberg Rathaus', 'Nürnberg Hauptmarkt']);
});

test('a favourite comes first only as far as the search went: a single letter at the beginning of a word (#245)', () => {
  // ("e" is inside "Hersbruck", but begins the words of four stops, as many as are asked for)
  assert.deepEqual(names('e', { limit: 4, favourites: favourites('Hersbruck Plärrer', 'Erlangen Berliner Pl.') }), ['Erlangen Berliner Pl.', ...names('e', { limit: 4 }).filter((name) => name !== 'Erlangen Berliner Pl.')].slice(0, 4));
  assert.ok(!names('e', { limit: 4, favourites: favourites('Hersbruck Plärrer') }).includes('Hersbruck Plärrer'));
  // (where they are too few, what has it inside is found, and so is the favourite)
  assert.equal(names('e', { favourites: favourites('Hersbruck Plärrer') })[0], 'Hersbruck Plärrer');
  // (and by a close spelling where nothing else is found)
  assert.deepEqual(names('hersbrück', { favourites: favourites('Hersbruck Plärrer') }), ['Hersbruck Plärrer']);
});

test('a favourite line comes first among the lines found, before one of exactly the name typed (#245)', () => {
  const agencies = (query, kept) => searchLines(index, query, { favourites: favouritesIn(index, { lines: kept }).lines }).map((line) => `${line.name} ${line.agency}${line.favourite ? ' ♥' : ''}`);
  assert.deepEqual(agencies('490', [keptLine('490', 'Landkreis Neuburg-Schrobenhausen')])[0], '490 Landkreis Neuburg-Schrobenhausen ♥');
  assert.deepEqual(agencies('33', [keptLine('331', 'Kraus Reisen Gmbh')]).slice(0, 2), ['331 Kraus Reisen Gmbh ♥', '33 Stadtverkehr Fürth']);
  // (one that does not match is not listed)
  assert.ok(!agencies('33', [keptLine('U1', 'VerkehrsAG Nürnberg')]).some((line) => line.startsWith('U1')));
});
