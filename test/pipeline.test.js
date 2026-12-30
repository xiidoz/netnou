import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import de from '../public/locales/de.js';
import en from '../public/locales/en.js';
import { Addresses } from '../server/lib/addresses.js';
import { Area, scopeId } from '../server/lib/area.js';
import { eachLine, parseCsvLine } from '../server/lib/csv.js';
import { readDataset, writeDataset } from '../server/lib/dataset.js';
import { buildDataset, joinPlatforms, tidyName } from '../server/lib/importer.js';
import { decodeFeed } from '../server/lib/pb.js';
import { agreedDelay, buildRealtime } from '../server/lib/realtime.js';
import { addDays, localDate, serviceDayStart, setTimeZone, weekday } from '../server/lib/time.js';
import { Timetable, lite, placesOf, positionAt, routeMode } from '../server/lib/timetable.js';
import { openZip } from '../server/lib/zip.js';
import { encodeFeed, makeZip } from './helpers.js';

// A tiny feed: stops A–C lie inside the box, X and Y far outside.
//   T1  U1  A 10:00 → B 10:10/10:12 → C 10:20   (daily)
//   T2  ICE X 09:00 → B 10:00/10:05 → Y 11:00   (daily; passes through the box)
//   T3  99  X 12:00 → Y 13:00                   (never touches the box)
//   T4  U1  C 25:00 → A 25:30                   (Fridays only, after midnight)
const FEED = {
  'agency.txt': 'agency_id,agency_name,agency_url,agency_timezone\n1,Testbetrieb,https://example.org,Europe/Berlin\n',
  'stops.txt': [
    'stop_name,parent_station,stop_id,stop_lat,stop_lon,location_type,platform_code',
    'Alpha,,SA,49.40,11.00,1,',
    'Alpha,SA,A,49.40,11.00,,1',
    '"Beta, Markt",,B,49.50,11.00,,',
    'Gamma,,C,49.60,11.10,,',
    'Fern Nord,,X,52.00,13.00,,',
    'Fern Süd,,Y,48.00,11.50,,',
  ].join('\r\n') + '\r\n',
  'routes.txt': 'route_long_name,route_short_name,agency_id,route_type,route_id,route_color,route_text_color\n,U1,1,1,R1,,\n,ICE 5,1,2,R2,,\n,99,1,3,R3,,\n',
  'trips.txt': 'route_id,service_id,trip_id\nR1,DAILY,T1\nR2,DAILY,T2\nR3,DAILY,T3\nR1,FRI,T4\n',
  'calendar.txt': [
    'monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date,service_id',
    '1,1,1,1,1,1,1,20261001,20261007,DAILY',
    '0,0,0,0,1,0,0,20261001,20261007,FRI',
  ].join('\n') + '\n',
  'calendar_dates.txt': 'service_id,exception_type,date\nDAILY,2,20261005\nDAILY,1,20261010\n',
  'stop_times.txt': [
    'trip_id,arrival_time,departure_time,stop_id,stop_sequence,stop_headsign,pickup_type,drop_off_type',
    'T1,10:00:00,10:00:00,A,0,"Gamma, Endstation",,',
    'T1,10:10:00,10:12:00,B,1,"Gamma, Endstation",,',
    'T1,10:20:00,10:20:00,C,2,"Gamma, Endstation",,',
    'T2,9:00:00,9:00:00,X,0,Fern Süd,,',
    'T2,10:00:00,10:05:00,B,1,Fern Süd,,',
    'T2,11:00:00,11:00:00,Y,2,Fern Süd,,',
    'T3,12:00:00,12:00:00,X,0,Fern Süd,,',
    'T3,13:00:00,13:00:00,Y,1,Fern Süd,,',
    'T4,25:00:00,25:00:00,C,0,Alpha,,',
    'T4,25:30:00,25:30:00,A,1,Alpha,,',
  ].join('\n') + '\n',
};
const AREA = Area.fromBbox([49.3, 10.8, 49.7, 11.3]);
const DAY = '20261003'; // a Saturday, CEST (UTC+2)
const at = (hhmm, date = DAY) => serviceDayStart(date) + +hhmm.slice(0, 2) * 3600 + +hhmm.slice(3) * 60;

let dir;
let timetable;

/**
 * Imports FEED with some of its files replaced.
 * @param options for buildDataset, e.g. another area or the operators to keep
 */
async function importFeed(files = {}, name = 'feed.zip', options = {}) {
  const zipPath = path.join(dir, name);
  fs.writeFileSync(zipPath, makeZip({ ...FEED, ...files }, { store: ['agency.txt'] }));
  const data = await buildDataset({ zipPath, area: AREA, ...options });
  // The server stores the dataset as a file and loads that: so does the test.
  const file = path.join(dir, `${name}.dataset`);
  writeDataset(file, data);
  return new Timetable(readDataset(file));
}

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'netnou-test-'));
  timetable = await importFeed();
});

after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('parseCsvLine handles quotes, escaped quotes and empty fields', () => {
  assert.deepEqual(parseCsvLine('a,b,,d'), ['a', 'b', '', 'd']);
  assert.deepEqual(parseCsvLine('1,"Rostock, Allee",,'), ['1', 'Rostock, Allee', '', '']);
  assert.deepEqual(parseCsvLine('"say ""hi""",x'), ['say "hi"', 'x']);
  assert.deepEqual(parseCsvLine('x,"last"'), ['x', 'last']);
  assert.deepEqual(parseCsvLine("'s-Heerenberg,,1"), ["'s-Heerenberg", '', '1']);
});

test('eachLine finds the lines however the bytes arrive', async () => {
  const bytes = Buffer.from('a,b\r\nGrün,Süd\n\nlast', 'utf8');
  // every chunk size: each line break and each two-byte character is cut in two at some point
  for (let size = 1; size <= bytes.length; size++) {
    const chunks = [];
    for (let i = 0; i < bytes.length; i += size) chunks.push(bytes.subarray(i, i + size));
    const lines = [];
    await eachLine(chunks, (line) => lines.push(line));
    assert.deepEqual(lines, ['a,b', 'Grün,Süd', '', 'last'], `chunks of ${size} bytes`);
  }
});

test('zip reader streams deflated and stored members', async () => {
  const zipPath = path.join(dir, 'feed.zip');
  const zip = await openZip(zipPath);
  try {
    for (const name of ['agency.txt', 'stop_times.txt']) {
      const chunks = [];
      for await (const chunk of await zip.stream(name)) chunks.push(chunk);
      assert.equal(Buffer.concat(chunks).toString('utf8'), FEED[name]);
    }
    await assert.rejects(zip.stream('missing.txt'), /not found/);
  } finally {
    await zip.close();
  }
});

test('a zip64 archive is read the same way', async () => {
  const zipPath = path.join(dir, 'zip64.zip');
  fs.writeFileSync(zipPath, makeZip(FEED, { store: ['agency.txt'], zip64: true }));
  const zip = await openZip(zipPath);
  try {
    assert.deepEqual([...zip.entries.keys()], Object.keys(FEED));
    for (const name of ['agency.txt', 'stop_times.txt']) {
      const chunks = [];
      for await (const chunk of await zip.stream(name)) chunks.push(chunk);
      assert.equal(Buffer.concat(chunks).toString('utf8'), FEED[name]);
    }
  } finally {
    await zip.close();
  }
  const data = await buildDataset({ zipPath, area: AREA });
  assert.deepEqual([...data.trips.id].sort(), ['T1', 'T2', 'T4']);
});

test('service days follow Europe/Berlin including the DST switch', () => {
  assert.equal(serviceDayStart('20261003'), Date.UTC(2026, 9, 2, 22) / 1000); // CEST
  assert.equal(serviceDayStart('20261201'), Date.UTC(2026, 10, 30, 23) / 1000); // CET
  // Clocks go back on 25 Oct 2026: GTFS counts from noon minus 12 h, not from midnight.
  assert.equal(serviceDayStart('20261025'), Date.UTC(2026, 9, 24, 23) / 1000);
  assert.equal(localDate(Date.UTC(2026, 9, 3, 21, 59) / 1000), '20261003');
  assert.equal(localDate(Date.UTC(2026, 9, 3, 22, 0) / 1000), '20261004');
  assert.equal(addDays('20261031', 1), '20261101');
  assert.equal(weekday('20261003'), 5);
});

test('the time zone of the feed can be set', () => {
  const berlin = at('10:05');
  setTimeZone('America/New_York');
  try {
    assert.equal(serviceDayStart('20261003'), Date.UTC(2026, 9, 3, 4) / 1000); // EDT (UTC-4)
    assert.equal(serviceDayStart('20261201'), Date.UTC(2026, 11, 1, 5) / 1000); // EST (UTC-5)
    // Clocks go back on 1 Nov 2026: the service day starts an hour after local midnight.
    assert.equal(serviceDayStart('20261101'), Date.UTC(2026, 10, 1, 5) / 1000);
    assert.equal(localDate(Date.UTC(2026, 9, 3, 3, 59) / 1000), '20261002');
    assert.equal(localDate(Date.UTC(2026, 9, 3, 4, 0) / 1000), '20261003');
    // the same timetable now runs six hours later
    assert.equal(at('10:05') - berlin, 6 * 3600);
    assert.ok(timetable.vehicles(at('10:05'), null).some((v) => v.id === `T1_${DAY}`));
    assert.deepEqual(timetable.vehicles(berlin, null), []);
    assert.equal(timetable.trip('T1', DAY, null).stops[0].dep, at('10:00'));
  } finally {
    setTimeZone('Europe/Berlin');
  }
  assert.equal(at('10:05'), berlin);
  assert.throws(() => setTimeZone('Mars/Olympus_Mons'), RangeError);
  assert.equal(at('10:05'), berlin);
});

test('importer keeps exactly the trips that touch the box', () => {
  assert.deepEqual([...timetable.tripIndex.keys()].sort(), ['T1', 'T2', 'T4']);
  // stops outside the box are kept for trips that continue beyond it
  assert.ok(timetable.stopIndex.has('X'));
  assert.equal(timetable.headsign(timetable.tripIndex.get('T1')), 'Gamma, Endstation');
  assert.equal(timetable.stops.name[timetable.stopIndex.get('B')], 'Beta, Markt');
  // platform A is grouped under its parent station SA
  assert.deepEqual(timetable.stations.map((s) => s.id).sort(), ['B', 'C', 'SA']);
  assert.deepEqual(timetable.stations.find((s) => s.id === 'B').modes, ['subway', 'longdistance']);
});

test('a station whose modes stop apart has their places, where they stop together it has none (#234)', async () => {
  // a bus of line 99 from a stop of Alpha 222 m north of its U-Bahn to Beta
  const apart = await importFeed({
    'stops.txt': `${FEED['stops.txt']}Alpha Busbahnhof,SA,A2,49.402,11.00,,\r\n`,
    'trips.txt': `${FEED['trips.txt']}R3,DAILY,T5\n`,
    'stop_times.txt': `${FEED['stop_times.txt']}T5,10:30:00,10:30:00,A2,0,Beta,,\nT5,10:40:00,10:40:00,B,1,Beta,,\n`,
  }, 'apart.zip');
  const alpha = apart.stations.find((s) => s.id === 'SA');
  assert.deepEqual(alpha.modes, ['subway', 'bus']);
  // (the U-Bahn first: two trips call at its stop, one at the bus's)
  assert.deepEqual(alpha.places, [{ lat: 49.4, lon: 11, modes: ['subway'] }, { lat: 49.402, lon: 11, modes: ['bus'] }]);
  // U-Bahn, ICE and bus at one stop of Beta: one place, and none listed
  assert.deepEqual(apart.stations.find((s) => s.id === 'B').modes, ['subway', 'bus', 'longdistance']);
  assert.equal(apart.stations.find((s) => s.id === 'B').places, undefined);
  assert.equal(timetable.stations.find((s) => s.id === 'SA').places, undefined);
});

test('the platforms of a stop that the feed lists apart are one station (#299)', async () => {
  // a bus of line 99 from a stop of Gamma 78 m north of its U-Bahn to Beta, and one from a stop of the name 400 m north
  const joined = await importFeed({
    'stops.txt': `${FEED['stops.txt']}Gamma,,C2,49.6007,11.10,,\r\nGamma,,C3,49.6036,11.10,,\r\n`,
    'trips.txt': `${FEED['trips.txt']}R3,DAILY,T5\nR3,DAILY,T6\n`,
    'stop_times.txt': `${FEED['stop_times.txt']}T5,10:30:00,10:30:00,C2,0,Beta,,\nT5,10:40:00,10:40:00,B,1,Beta,,\nT6,11:30:00,11:30:00,C3,0,Beta,,\nT6,11:40:00,11:40:00,B,1,Beta,,\n`,
  }, 'platforms.zip');
  // the first is a platform of the busier stop, its U-Bahn, as the platforms of a parent station are; the other a stop apart
  assert.deepEqual(joined.stations.filter((s) => s.name === 'Gamma').map((s) => s.id).sort(), ['C', 'C3']);
  const gamma = joined.stations.find((s) => s.id === 'C');
  assert.deepEqual([gamma.lat, gamma.lon, gamma.modes], [49.6, 11.1, ['subway', 'bus']]);
  assert.deepEqual(gamma.places.map((place) => place.modes), [['subway'], ['bus']]);
  // its board has the departures of both, and its lines are those of both
  assert.ok(joined.departures('C', at('10:00'), null).departures.some((dep) => dep.line === '99'));
  assert.deepEqual(joined.linesAt('C', at('10:00'), null).map((line) => line.name).sort(), ['99', 'U1']);
});

test('stops of one name are joined around a parent station of the feed, else around the busiest of them (#299)', () => {
  const stops = {
    name: ['Ort', 'Ort', 'Kirche', 'Kirche', 'Hbf', 'Hbf Gleis 1', 'Hbf', 'Hbf', '?!', '?!', 'Ried', 'Ried', 'Messe', 'Messe U', 'Messe', 'Messe Bus'],
    lat: [50.77019, 50.76985, 48, 48.0036, 49.4456, 49.4456, 49.4466, 49.6, 49, 49, 48.1, 48.1, 48.2, 48.2, 48.2009, 48.2009],
    lon: [7.18079, 7.17971, 11, 11, 11.083, 11.083, 11.083, 11, 11, 11, 11.5, 11.50001, 11.6, 11.6, 11.6, 11.6],
    parent: [-1, -1, -1, -1, -1, 4, -1, -1, -1, -1, -1, -1, -1, 12, -1, 14],
  };
  const calls = [285, 215, 10, 20, 0, 100, 500, 5, 1, 1, 5, 5, 0, 50, 0, 80];
  joinPlatforms(stops, calls);
  assert.deepEqual(stops.parent, [
    // two platforms 85 m apart: one stop, the busier its station; 400 m apart: two
    -1, 0, -1, -1,
    // a stop of the name of a parent station 111 m from it is one of its platforms, though busier; one far away is not
    -1, 4, 4, -1,
    // stops without a name in letters stay apart; of as busy ones the southernmost, then the westernmost is the station
    -1, -1, -1, 10,
    // of two parent stations of a name 100 m apart the busier is the station, and the platforms of the other go with it
    14, 14, -1, 14,
  ]);
});

test('the modes of a station within 25 m of each other are one of its places', () => {
  // about 11 m and 33 m north of the U-Bahn
  const near = { mode: 'tram', lat: 49.4001, lon: 11, weight: 5 };
  const far = { mode: 'bus', lat: 49.4003, lon: 11, weight: 1 };
  const subway = { mode: 'subway', lat: 49.4, lon: 11, weight: 9 };
  assert.deepEqual(placesOf([far, near, subway]), [{ lat: 49.4, lon: 11, modes: ['subway', 'tram'] }, { lat: 49.4003, lon: 11, modes: ['bus'] }]);
  // all within 25 m: one place, so none
  assert.equal(placesOf([subway, near]), null);
  // the busiest place first, its modes in the order of MODES
  assert.deepEqual(placesOf([{ ...far, weight: 20 }, subway]).map((place) => place.modes), [['bus'], ['subway']]);
});

test('importer copes with a byte order mark, rows out of order, missing times and trip_headsign', async () => {
  const other = await importFeed({
    // a quoted header behind a byte order mark, as some exporters write it
    'stops.txt': [
      '\uFEFF"stop_name","parent_station","stop_id","stop_lat","stop_lon"',
      'Alpha,,SA,49.40,11.00',
      'Alpha,SA,A,49.40,11.00',
      '"Beta, Markt",,B,49.50,11.00',
      'Gamma,,C,49.60,11.10',
      'Fern Nord,,X,52.00,13.00',
      'Fern Süd,,Y,48.00,11.50',
    ].join('\n'),
    'trips.txt': '\uFEFFroute_id,service_id,trip_id,trip_headsign\nR1,DAILY,T1,Gamma über Beta\nR2,DAILY,T2,\nR1,DAILY,T5,Gamma\nR1,DAILY,T6,Gamma\n',
    'stop_times.txt': [
      '\uFEFFtrip_id,arrival_time,departure_time,stop_id,stop_sequence',
      // T1 backwards, with no times at the stop in the middle
      'T1,10:20:00,10:20:00,C,30',
      'T1,,,B,20',
      'T1,10:00:00,10:02:00,A,10',
      'T2,9:00:00,9:00:00,X,0',
      'T2,10:00:00,10:05:00,B,1',
      'T2,11:00:00,11:00:00,Y,2',
      // times missing at the first or the last stop cannot be filled in
      'T5,,,A,0',
      'T5,10:10:00,10:10:00,B,1',
      'T6,10:00:00,10:00:00,A,0',
      'T6,,,B,1',
    ].join('\n'),
  }, 'other.zip');
  assert.deepEqual([...other.tripIndex.keys()].sort(), ['T1', 'T2']);
  assert.deepEqual(other.stations.map((s) => s.id).sort(), ['B', 'C', 'SA']);

  const t1 = other.tripIndex.get('T1');
  assert.deepEqual(Array.from(other.stopsOf(t1), (s) => other.stops.id.get(s)), ['A', 'B', 'C']);
  assert.deepEqual([0, 1, 2].map((p) => other.seq(t1, p)), [10, 20, 30]);
  // B lies halfway between the departure from A and the arrival at C
  assert.deepEqual([0, 1, 2].map((p) => other.schedArr(t1, p)), [36000, 36660, 37200]);
  assert.deepEqual([0, 1, 2].map((p) => other.schedDep(t1, p)), [36120, 36660, 37200]);
  // stop_times.txt has no stop_headsign: trips.txt is asked, then the last stop
  assert.equal(other.headsign(t1), 'Gamma über Beta');
  assert.equal(other.headsign(other.tripIndex.get('T2')), 'Fern Süd');

  // realtime updates are matched by stop_sequence, not by position
  const rt = buildRealtime(other, decodeFeed(encodeFeed({ timestamp: 1, tripUpdates: [{ tripId: 'T1', startDate: DAY, stops: [{ seq: 20, stopId: 'B', arr: { delay: 60 } }] }] })));
  assert.deepEqual(rt.byDate.get(DAY).get(t1).arrDelay, [null, 60, 60]);
});

test('destinations and stop names lose the marks a sign turns into a line break or a gap, and nothing else (#223)', () => {
  const tidied = [
    // a word broken at the end of a line: one again, with its hyphen where a capital goes on
    ['Meistersinger- _halle', 'Meistersingerhalle'],
    ['Kriegsopfer- _siedlung', 'Kriegsopfersiedlung'],
    ['Hammerstatt-\\nIndustriegebiet Nord', 'Hammerstatt-Industriegebiet Nord'],
    ['Ernst- _Reuter-Platz', 'Ernst-Reuter-Platz'],
    // a dash with a space before it parts names
    ['Z O H - Hbf. -\\nHohe Warte', 'Z O H - Hbf. - Hohe Warte'],
    // "_", a written "\n" or "\t": a gap, and spaces count once
    ['Großreuth _bei Schweinau', 'Großreuth bei Schweinau'],
    ['Limburg ZOB, Süd Bussteig_A', 'Limburg ZOB, Süd Bussteig A'],
    ['Fahrt_endet_hier', 'Fahrt endet hier'],
    ['Forchheim ZOB/Bhf.\\nüber Heroldsbach', 'Forchheim ZOB/Bhf. über Heroldsbach'],
    ['First\\nBahnhof\\tLotzenäcker', 'First Bahnhof Lotzenäcker'],
    ['Erlangen Hauptbahnhof             29', 'Erlangen Hauptbahnhof 29'],
    ['_', ''],
    // what is no such mark stays as the operator wrote it
    ['Bretzenheim, Lindenm.\\Natursch', 'Bretzenheim, Lindenm.\\Natursch'],
    ['Kranichstein Bahnhof | Haltestelle 0 | WendeschleifeRechtesG', 'Kranichstein Bahnhof | Haltestelle 0 | WendeschleifeRechtesG'],
    ['Spalt- Fünfbronn', 'Spalt- Fünfbronn'],
  ];
  for (const [text, tidy] of tidied) assert.equal(tidyName(text), tidy, text);
});

test('the import keeps destinations and stop names so (#223)', async () => {
  const tidy = await importFeed({
    'stops.txt': FEED['stops.txt'].replace('Gamma,,C', 'Gamma_Nord,,C'),
    'trips.txt': 'route_id,service_id,trip_id,trip_headsign\nR1,DAILY,T1,\nR2,DAILY,T2,Fern  Süd\nR3,DAILY,T3,\nR1,FRI,T4,\n',
    'stop_times.txt': FEED['stop_times.txt'].replaceAll('"Gamma, Endstation"', 'Gamma End- _station').replaceAll(',Fern Süd,', ',,'),
  }, 'tidy.zip');
  assert.equal(tidy.stops.name[tidy.stopIndex.get('C')], 'Gamma Nord');
  assert.equal(tidy.trip('T1', DAY, null).to, 'Gamma Endstation');
  assert.equal(tidy.trip('T1', DAY, null).stops[2].name, 'Gamma Nord');
  assert.deepEqual(tidy.departures('B', at('09:59'), null).departures.map((d) => d.to), ['Fern Süd', 'Gamma Endstation']);
});

test('a trip goes where its operator says at each stop, and what is said at its last stop is no destination (#225)', async () => {
  const signed = await importFeed({
    'trips.txt': 'route_id,service_id,trip_id,trip_headsign\nR1,DAILY,T1,\nR2,DAILY,T2,Fern Süd über Beta\nR3,DAILY,T3,\nR1,FRI,T4,\n',
    'stop_times.txt': [
      'trip_id,arrival_time,departure_time,stop_id,stop_sequence,stop_headsign,pickup_type,drop_off_type',
      // T1 backwards: a "via" that is behind it from Beta on, and what its operator gives at the last stop
      'T1,10:20:00,10:20:00,C,2,Fahrt endet hier,,',
      'T1,10:10:00,10:12:00,B,1,Gamma,,',
      'T1,10:00:00,10:00:00,A,0,Gamma über Beta,,',
      // T2 has its own at Beta only: trips.txt has the one for the other stops
      'T2,9:00:00,9:00:00,X,0,,,',
      'T2,10:00:00,10:05:00,B,1,Fern Süd,,',
      'T2,11:00:00,11:00:00,Y,2,,,',
      'T4,25:00:00,25:00:00,C,0,Alpha,,',
      'T4,25:30:00,25:30:00,A,1,Alpha,,',
    ].join('\n') + '\n',
  }, 'signed.zip');
  const [t1, t2, t4] = ['T1', 'T2', 'T4'].map((id) => signed.tripIndex.get(id));
  assert.deepEqual([0, 1, 2].map((p) => signed.headsignAt(t1, p)), ['Gamma über Beta', 'Gamma', 'Gamma']);
  assert.deepEqual([0, 1, 2].map((p) => signed.headsignAt(t2, p)), ['Fern Süd über Beta', 'Fern Süd', 'Fern Süd']);
  assert.deepEqual([0, 1].map((p) => signed.headsignAt(t4, p)), ['Alpha', 'Alpha']);

  // a departure goes where the operator says at its stop
  assert.deepEqual(signed.departures('SA', at('09:55'), null).departures.map((d) => [d.line, d.to]), [['U1', 'Gamma über Beta']]);
  assert.deepEqual(signed.departures('B', at('09:59'), null).departures.map((d) => [d.line, d.to]), [['ICE 5', 'Fern Süd'], ['U1', 'Gamma']]);
  // a vehicle where it says at the stop ahead, also on the way to its last one
  const to = (now) => Object.fromEntries(signed.vehicles(now, null).map((v) => [v.line, v.to]));
  assert.deepEqual(to(at('09:30')), { 'ICE 5': 'Fern Süd' });
  assert.deepEqual(to(at('10:05')), { U1: 'Gamma', 'ICE 5': 'Fern Süd' });
  assert.deepEqual(to(at('10:15')), { U1: 'Gamma', 'ICE 5': 'Fern Süd' });
  // a trip where it sets out for, and at each stop where it goes from there
  const trip = signed.trip('T1', DAY, null);
  assert.equal(trip.to, 'Gamma über Beta');
  assert.deepEqual(trip.stops.map((stop) => stop.to), ['Gamma über Beta', 'Gamma', 'Gamma']);
  // the destinations of a line are those its trips set out for
  assert.deepEqual(signed.lines.find((line) => line.name === 'U1').headsigns, new Map([['Gamma über Beta', 1], ['Alpha', 1]]));
});

test('a stop of a trip has the town of its station, where one is known (#246), and so has the page of a stop (#254)', async () => {
  const zipPath = path.join(dir, 'towns.zip');
  fs.writeFileSync(zipPath, makeZip(FEED, { store: ['agency.txt'] }));
  const data = await buildDataset({ zipPath, area: AREA });
  // (as import-worker.js adds them: Alpha's station and Beta in towns, Gamma beyond the extracts; "Beta, Markt" says its town, Alpha does not)
  const of = { SA: 0, B: 1 };
  const town = data.stops.town.map((_, i) => of[data.stops.id.get(i)] ?? -1);
  const file = path.join(dir, 'towns.dataset');
  writeDataset(file, { ...data, towns: ['Nürnberg', 'Beta'], districts: ['', ''], stops: { ...data.stops, town } });
  const placed = new Timetable(readDataset(file));
  // the platform A has the town of its station
  assert.deepEqual(placed.trip('T1', DAY, null).stops.map((stop) => [stop.name, stop.town]), [['Alpha', 'Nürnberg'], ['Beta, Markt', 'Beta'], ['Gamma', null]]);
  assert.deepEqual(timetable.trip('T1', DAY, null).stops.map((stop) => stop.town), [null, null, null]);
  // the departures of a station name its town
  assert.deepEqual(['SA', 'B', 'C'].map((id) => placed.departures(id, at('09:55'), null).town), ['Nürnberg', 'Beta', null]);
  assert.equal(timetable.departures('SA', at('09:55'), null).town, null);
  // and the title and description of its page have it, where its name does not say it
  const words = new Addresses(placed);
  const station = (name) => placed.stations.findIndex((one) => one.name === name);
  const alpha = words.stationWords(station('Alpha'), 'de', de);
  assert.deepEqual([alpha.title, alpha.description], ['Abfahrten Alpha, Nürnberg live', 'Abfahrten an der Haltestelle Alpha in Nürnberg in Echtzeit: U1, live auf der Karte.']);
  const english = words.stationWords(station('Alpha'), 'en', en);
  assert.deepEqual([english.title, english.description], ['Alpha, Nürnberg departures live', 'Departures at Alpha in Nürnberg in real time: U1, live on the map.']);
  assert.equal(words.stationWords(station('Beta, Markt'), 'de', de).title, 'Abfahrten Beta, Markt live');
  assert.equal(words.stationWords(station('Gamma'), 'de', de).title, 'Abfahrten Gamma live');
});

test('a trip whose rows come in two runs is put together, where the feed first names it', async () => {
  const split = await importFeed({
    'stop_times.txt': [
      'trip_id,arrival_time,departure_time,stop_id,stop_sequence,stop_headsign,pickup_type,drop_off_type',
      // T1 as far as B, which is a trip already; its last stop follows further down
      'T1,10:00:00,10:00:00,A,0,"Gamma, Endstation",,',
      'T1,10:10:00,10:12:00,B,1,"Gamma, Endstation",,',
      // one stop of T4, which is none yet
      'T4,25:00:00,25:00:00,C,0,Alpha,,',
      'T2,9:00:00,9:00:00,X,0,Fern Süd,,',
      'T2,10:00:00,10:05:00,B,1,Fern Süd,,',
      'T2,11:00:00,11:00:00,Y,2,Fern Süd,,',
      'T1,10:20:00,10:20:00,C,2,"Gamma, Endstation",,',
      'T4,25:30:00,25:30:00,A,1,Alpha,,',
    ].join('\n') + '\n',
  }, 'split.zip');
  assert.deepEqual([...split.tripIndex.keys()], ['T1', 'T4', 'T2']);
  for (const [id, date] of [['T1', DAY], ['T2', DAY], ['T4', '20261002']]) {
    assert.deepEqual(split.trip(id, date, null), timetable.trip(id, date, null), id);
  }
  // T1 shared its two stops with nobody; the three it has now are one sequence, as in the feed that has them together
  const t1 = split.tripIndex.get('T1');
  assert.deepEqual(Array.from(split.stopsOf(t1), (s) => split.stops.id.get(s)), ['A', 'B', 'C']);
  assert.deepEqual(split.vehicles(at('10:05'), null).map((v) => [v.id, v.lat, v.lon]), timetable.vehicles(at('10:05'), null).map((v) => [v.id, v.lat, v.lon]));
});

test('an area without stops is reported with a hint at the settings', async () => {
  const zipPath = path.join(dir, 'feed.zip');
  await assert.rejects(buildDataset({ zipPath, area: Area.fromBbox([10.8, 49.3, 11.3, 49.7]) }), /no stops in the area; check NETNOU_BBOX or NETNOU_AREA_FILE/);
});

test('without an area an instance has everything the feed has', async () => {
  const all = await importFeed({}, 'all.zip', { area: null });
  assert.deepEqual([...all.tripIndex.keys()].sort(), ['T1', 'T2', 'T3', 'T4']);
  // every stop belongs to it: the stations far outside the box are listed and have departures
  assert.deepEqual(all.stations.map((s) => s.id).sort(), ['B', 'C', 'SA', 'X', 'Y']);
  // (the 99 within two hours, and as that is all, the next one: tomorrow's ICE, #165)
  assert.deepEqual(all.departures('X', at('11:55'), null).departures.map((d) => d.line), ['99', 'ICE 5']);
  assert.equal(timetable.departures('X', at('11:55'), null), null);
  // what it covers is the rectangle around its stops
  assert.deepEqual(all.bbox, [48, 11, 52, 13]);
  // the bus that never touches the box is under way
  assert.deepEqual(all.vehicles(at('12:30'), null).map((v) => v.id), [`T3_${DAY}`]);
  assert.deepEqual(timetable.vehicles(at('12:30'), null), []);
  // (with an area it is the stops in and around it that count)
  assert.deepEqual(timetable.bbox, [49.4, 11, 49.6, 11.1]);
});

// The feed with a second operator, whose one line (the 99) never touches the box.
const OPERATORS = {
  'agency.txt': FEED['agency.txt'] + '2,"Fernbus, Nord GmbH",https://example.org,Europe/Berlin\n',
  'routes.txt': FEED['routes.txt'].replace(',99,1,3,R3', ',99,2,3,R3'),
};
const operator = (name) => ({ name, key: name.trim().toLowerCase() });

test('an instance may keep the trips of some operators, in its area or wherever they run', async () => {
  const zipPath = path.join(dir, 'operators.zip');
  fs.writeFileSync(zipPath, makeZip({ ...FEED, ...OPERATORS }));
  const ids = async (options) => [...(await buildDataset({ zipPath, ...options })).trips.id].sort();

  // one operator without an area: its trips and no others
  const fernbus = await importFeed(OPERATORS, 'operators.zip', { area: null, agencies: [operator('Fernbus, Nord GmbH')] });
  assert.deepEqual([...fernbus.tripIndex.keys()], ['T3']);
  assert.deepEqual(fernbus.stations.map((s) => s.id).sort(), ['X', 'Y']);
  assert.deepEqual(fernbus.bbox, [48, 11.5, 52, 13]);
  assert.deepEqual(fernbus.searchList().list.lines.agencies, ['Fernbus, Nord GmbH']);
  // the name counts without its capitals
  assert.deepEqual(await ids({ area: null, agencies: [operator('TESTBETRIEB')] }), ['T1', 'T2', 'T4']);
  // an area and operators: a trip has to pass both
  assert.deepEqual(await ids({ area: AREA, agencies: [operator('Testbetrieb')] }), ['T1', 'T2', 'T4']);
  assert.deepEqual(await ids({ area: AREA, agencies: [operator('Testbetrieb'), operator('Fernbus, Nord GmbH')] }), ['T1', 'T2', 'T4']);
  assert.deepEqual(await ids({ area: null, agencies: [operator('Testbetrieb'), operator('Fernbus, Nord GmbH')] }), ['T1', 'T2', 'T3', 'T4']);
  await assert.rejects(buildDataset({ zipPath, area: AREA, agencies: [operator('Fernbus, Nord GmbH')] }), /^Error: no trip of the operators in NETNOU_AGENCIES serves a stop in the area; NETNOU_AREA=Germany takes their trips wherever they run$/);

  // a name the feed does not have is named, with what the feed has that is like it
  await assert.rejects(
    buildDataset({ zipPath, area: null, agencies: [operator('Testbetrieb'), operator('Fernbus Nord')] }),
    /^Error: the feed has no operator "Fernbus Nord" \(it has "Fernbus, Nord GmbH"\); NETNOU_AGENCIES takes the names as agency\.txt of the feed has them \(agency_name\), of which there are 2$/,
  );
  await assert.rejects(buildDataset({ zipPath, area: AREA, agencies: [operator('Bahn'), operator('Bus')] }), /^Error: the feed has no operator "Bahn" and none called "Bus"; /);

  // what a dataset was made for is in it: an area alone as before, else the area and the operators
  const made = async (options) => (await buildDataset({ zipPath, ...options })).area;
  assert.equal(await made({ area: AREA }), AREA.id);
  assert.equal(await made({ area: null }), scopeId(null, null));
  assert.equal(await made({ area: AREA, agencies: [operator('Testbetrieb')] }), scopeId(AREA, ['testbetrieb']));
});

// The feed with a code before the names of its operators (#305), as gtfs.de writes them since its timetable of
// 31 October 2026: the U1 under two codes of one name, the 99 of an operator whose name begins with six letters
const CODES = {
  'agency.txt': 'agency_id,agency_name,agency_url,agency_timezone\n1,800714 DB Regio AG Bayern,https://example.org,Europe/Berlin\n2,8007D4 DB Regio AG Bayern,https://example.org,Europe/Berlin\n3,KomBus GmbH,https://example.org,Europe/Berlin\n',
  'routes.txt': FEED['routes.txt'].replace(',99,1,3,R3', ',99,3,3,R3') + ',U1,2,1,R4,,\n',
  'trips.txt': FEED['trips.txt'].replace('R1,FRI,T4', 'R4,FRI,T4'),
};

test('an operator is named without a code before its name, and one name behind several codes is one operator (#305)', async () => {
  const coded = await importFeed(CODES, 'codes.zip', { area: null });
  assert.deepEqual(coded.searchList().list.lines.agencies, ['DB Regio AG Bayern', 'KomBus GmbH']);
  // the U1 of both codes is one line, as it was before the codes
  assert.deepEqual(coded.lines.filter((line) => line.name === 'U1').map(({ agency, trips }) => [agency, trips]), [['DB Regio AG Bayern', 2]]);
  // NETNOU_AGENCIES: the name without its code takes all its codes; a name with its code that one alone
  const zipPath = path.join(dir, 'codes.zip');
  const ids = async (agencies) => [...(await buildDataset({ zipPath, area: null, agencies })).trips.id].sort();
  assert.deepEqual(await ids([operator('DB Regio AG Bayern')]), ['T1', 'T2', 'T4']);
  assert.deepEqual(await ids([operator('8007D4 DB Regio AG Bayern')]), ['T4']);
  assert.deepEqual(await ids([operator('KomBus GmbH')]), ['T3']);
});

test('a line is the trips of a name, mode and operator that share stations: of one name in places apart each is a line (#152)', async () => {
  // a second U1 of the operator, between two stops of its own in the area
  const apart = await importFeed({
    'stops.txt': `${FEED['stops.txt']}Delta,,D,49.35,10.90,,\r\nEpsilon,,E,49.36,10.90,,\r\n`,
    'routes.txt': `${FEED['routes.txt']},U1,1,1,R5,,\n`,
    'trips.txt': `${FEED['trips.txt']}R5,DAILY,T5\n`,
    'stop_times.txt': `${FEED['stop_times.txt']}T5,10:00:00,10:00:00,D,0,,,\nT5,10:10:00,10:10:00,E,1,,,\n`,
  }, 'apart.zip');
  const [first, second] = apart.lines.flatMap((line, i) => (line.name === 'U1' ? [i] : []));
  // the U1 from Alpha by way of Beta to Gamma and back on Fridays, and the one from Delta to Epsilon, each with the
  // middle of its stations
  assert.deepEqual([first, second].map((i) => [apart.lines[i].trips, apart.lines[i].place]), [[2, [49.5, 11.03333]], [1, [49.355, 10.9]]]);
  assert.deepEqual(timetable.lines.filter((line) => line.name === 'U1').length, 1);
  // asked for by its name, the busiest; by its place too, the nearest
  const u1 = { name: 'U1', mode: 'subway', agency: 'Testbetrieb' };
  assert.equal(apart.lineNumber(u1), first);
  assert.equal(apart.lineNumber(u1, [49.36, 10.91]), second);
  assert.equal(apart.lineNumber(u1, [49.6, 11.1]), first);
  // a trip knows the place of its line, and its vehicle the line
  assert.deepEqual(apart.trip('T5', DAY, null).lineAt, [49.355, 10.9]);
  const lineOf = Object.fromEntries(apart.vehicles(at('10:05'), null).map((v) => [v.id.split('_')[0], v.lineIndex]));
  assert.deepEqual([lineOf.T1, lineOf.T5], [first, second]);
  // where each runs, and the search lists both
  assert.deepEqual(apart.lineRoute(second, at('10:05')), { paths: [[49.35, 10.9, 49.36, 10.9]], stations: [49.35, 10.9, 49.36, 10.9], bounds: [49.35, 10.9, 49.36, 10.9] });
  assert.equal(apart.searchList().list.lines.name.filter((name) => name === 'U1').length, 2);
});

test('a line that runs only at night has its route after midnight until its trips of the day before have arrived (#189)', async () => {
  // a night bus from Gamma to Alpha, on Fridays only, after midnight
  const night = await importFeed({
    'routes.txt': `${FEED['routes.txt']},N1,1,3,R7,,\n`,
    'trips.txt': `${FEED['trips.txt']}R7,FRI,T7\n`,
    'stop_times.txt': `${FEED['stop_times.txt']}T7,24:40:00,24:40:00,C,0,,,\nT7,25:40:00,25:40:00,A,1,,,\n`,
  }, 'night.zip');
  const n1 = night.lineNumber({ name: 'N1', mode: 'bus', agency: 'Testbetrieb' });
  const route = { paths: [[49.6, 11.1, 49.4, 11]], stations: [49.6, 11.1, 49.4, 11], bounds: [49.4, 11, 49.6, 11.1] };
  const none = { paths: [], stations: [], bounds: null };
  // on Friday evening, and on Saturday before it leaves (00:30), while it runs (01:15) and until it has arrived (01:40)
  for (const hhmm of ['20:00', '24:30', '25:15', '25:40']) assert.deepEqual(night.lineRoute(n1, at(hhmm, '20261002')), route, hhmm);
  assert.deepEqual(night.vehicles(at('25:15', '20261002'), null).map((v) => v.id), ['T4_20261002', 'T7_20261002']);
  // then none: it runs neither on Saturday nor in the night before Sunday
  for (const time of [at('25:41', '20261002'), at('12:00'), at('25:15')]) assert.deepEqual(night.lineRoute(n1, time), none);
});

test('calendar and calendar_dates decide which days a trip runs', () => {
  const t1 = timetable.tripIndex.get('T1');
  assert.ok(timetable.runsOn(t1, '20261003'));
  assert.ok(!timetable.runsOn(t1, '20261005')); // removed by exception
  assert.ok(timetable.runsOn(t1, '20261010')); // added by exception
  assert.ok(!timetable.runsOn(t1, '20261008')); // outside the calendar range
  const t4 = timetable.tripIndex.get('T4');
  assert.ok(timetable.runsOn(t4, '20261002') && !timetable.runsOn(t4, '20261003'));
});

test('routeMode tells S-Bahn, regional and long-distance trains apart', () => {
  assert.equal(routeMode(2, 'S1'), 'suburban');
  assert.equal(routeMode(2, 'RE10'), 'regional');
  assert.equal(routeMode(2, 'ICE 29'), 'longdistance');
  assert.equal(routeMode(2, 'IC 61'), 'longdistance');
  assert.equal(routeMode(0, 'D'), 'tram');
  assert.equal(routeMode(1, 'U1'), 'subway');
  assert.equal(routeMode(3, 'N3'), 'bus');
  assert.equal(routeMode(700, '36'), 'other'); // the extended route types of buses, trams and trains are not known
});

test('routeMode makes a line named U and a number a U-Bahn, also with the route type of a tram (#302)', () => {
  // as the feed of 31 October 2026 has Nürnberg's U1 to U3, and Dortmund's U43 and U44
  assert.deepEqual(['U1', 'U 3', 'U43'].map((name) => routeMode(0, name)), ['subway', 'subway', 'subway']);
  // a tram of another name stays one, and a bus named U, as replacement buses are, a bus; a train named U28 a train
  assert.deepEqual([routeMode(0, '4'), routeMode(0, 'U'), routeMode(0, 'UB1'), routeMode(0, undefined), routeMode(3, 'U2'), routeMode(2, 'U28')], ['tram', 'tram', 'tram', 'tram', 'bus', 'regional']);
});

test('routeMode makes ferries and cable cars and monorails kinds of their own, and trolleybuses buses', () => {
  const kinds = (types) => types.map((type) => routeMode(type, ''));
  // ferries; of the extended types water transport (1000s) and ferry service (1200)
  assert.deepEqual(kinds([4, 1000, 1008, 1021, 1200]), Array(5).fill('ferry'));
  // cable tram, aerial lift, funicular (in the feed of Germany: suspension railways, rack railways, cable cars), monorail;
  // of the extended types monorail (405), aerial lifts (1300s) and funiculars (1400s)
  assert.deepEqual(kinds([5, 6, 7, 12, 405, 1300, 1304, 1400, 1402]), Array(9).fill('cable'));
  // trolleybuses; of the extended types trolleybus service (800)
  assert.deepEqual(kinds([11, 800]), ['bus', 'bus']);
  // of the extended types coach service (200s)
  assert.deepEqual(kinds([200, 202, 209]), Array(3).fill('coach'));
  // everything else
  assert.deepEqual(kinds([1100, 1500, 1700, 99]), Array(4).fill('other'));
});

test('the reduced form of a vehicle is nowhere seen to be off, also where it stops on the way', () => {
  // half a minute before the U1 gets to B, where it stands for two: there from then on, not on its way at half the speed
  const now = at('10:09') + 30;
  const u1 = timetable.vehicles(now, null).find((v) => v.id === `T1_${DAY}`);
  const [, lat, , ...rest] = lite(u1, now, 11);
  assert.ok(Math.abs(lat - 49.495) < 1e-5, `${lat}`);
  assert.deepEqual(rest, [at('10:10'), 49.5, 11, now + 60, 49.5, 11]);
  // (a map of the whole country does not show the difference: there the two ends are enough)
  assert.equal(lite(u1, now, 4).length, 6);

  // Every vehicle at every second of the minute, by how many pixels it is off: a quarter at the most, and what the places are rounded by.
  let more = 0;
  for (let time = at('09:55'); time < at('10:35'); time += 17) {
    for (const v of timetable.vehicles(time, null)) {
      for (const zoom of [5, 9, 11.75]) {
        const knots = lite(v, time, zoom);
        if (knots.length > 6) more++;
        assert.deepEqual([knots[0], knots.at(-3)], [time, time + 60]);
        const px = (512 * 2 ** zoom) / 360;
        for (let s = 0; s <= 60; s++) {
          const [[a, b], [c, d]] = [positionAt(knots, time + s), positionAt(v.knots, time + s)];
          const off = Math.hypot((a - c) / Math.cos((c * Math.PI) / 180), b - d) * px;
          assert.ok(off < 0.25 + 2e-5 * px, `${v.id} at zoom ${zoom}, ${s} s on: ${off} px`);
        }
      }
    }
  }
  assert.ok(more > 0);
});

test('vehicles are interpolated between stops along the schedule', () => {
  const vehicles = timetable.vehicles(at('10:05'), null);
  const u1 = vehicles.find((v) => v.id === `T1_${DAY}`);
  assert.equal(u1.line, 'U1');
  assert.equal(u1.mode, 'subway');
  assert.equal(u1.delay, null);
  const [lat, lon] = positionAt(u1.knots, at('10:05'));
  assert.ok(Math.abs(lat - 49.45) < 1e-6 && Math.abs(lon - 11.0) < 1e-6); // halfway A → B
  // the reduced form for zoomed-out maps: where it is now and in a minute
  const reduced = lite(u1, at('10:05'), 12);
  assert.deepEqual([reduced.length, reduced[0], reduced[3]], [6, at('10:05'), at('10:06')]);
  assert.ok(Math.abs(reduced[1] - 49.45) < 1e-5 && Math.abs(reduced[4] - 49.46) < 1e-5, `lite ${reduced}`);
  // dwelling at B between 10:10 and 10:12
  assert.deepEqual(positionAt(timetable.vehicles(at('10:11'), null).find((v) => v.id === u1.id).knots, at('10:11')), [49.5, 11.0]);

  // the ICE stands at B inside the box at 10:02 – and is followed outside the
  // box as well: ten minutes after leaving X it is still far in the north
  assert.ok(timetable.vehicles(at('10:02'), null).some((v) => v.id === `T2_${DAY}`));
  const ice = timetable.vehicles(at('09:10'), null).find((v) => v.id === `T2_${DAY}`);
  assert.ok(ice.lat > 51.5 && ice.lat < 51.7, `ICE at ${ice.lat}`);
  // nothing runs before the first departure or after the last arrival
  assert.deepEqual(timetable.vehicles(at('08:00'), null), []);
  assert.deepEqual(timetable.vehicles(at('12:00'), null), []);
});

// The feed knows nothing of trains that run coupled. What gives them away is
// that they share the way from stop to stop, at the same times.
// RE14 (T5) and RE28 (T6) leave A as one train and part at B; two buses (T7, T8) have the same times all the way.
const COUPLED = {
  'routes.txt': FEED['routes.txt'] + ',RE14,1,2,R4,,\n,RE28,1,2,R5,,\n',
  'trips.txt': FEED['trips.txt'] + 'R4,DAILY,T5\nR5,DAILY,T6\nR3,DAILY,T7\nR3,DAILY,T8\n',
  'stop_times.txt': FEED['stop_times.txt'] + [
    'T5,10:30:00,10:30:00,A,0,Gamma,,',
    'T5,10:40:00,10:44:00,B,1,Gamma,,',
    'T5,10:55:00,10:55:00,C,2,Gamma,,',
    'T6,10:30:00,10:30:00,A,0,Fern Nord,,',
    'T6,10:40:00,10:46:00,B,1,Fern Nord,,',
    'T6,12:00:00,12:00:00,X,2,Fern Nord,,',
    'T7,10:30:00,10:30:00,A,0,Gamma,,',
    'T7,10:40:00,10:40:00,B,1,Gamma,,',
    'T8,10:30:00,10:30:00,A,0,Gamma,,',
    'T8,10:40:00,10:40:00,B,1,Gamma,,',
  ].join('\n') + '\n',
};

test('trains that share their way and its times are one unit until they part', async () => {
  const coupled = await importFeed(COUPLED, 'coupled.zip');
  const unitsAt = (hhmm) => Object.fromEntries(coupled.vehicles(at(hhmm), null).map((v) => [v.id.split('_')[0], v.unit]));

  // under way from A to B, and before that at A, about to leave
  for (const time of ['10:35', '10:30']) {
    const units = unitsAt(time);
    assert.ok(units.T5, `${time}: the RE14 is part of a unit`);
    assert.equal(units.T5, units.T6, `${time}: the same one as the RE28`);
    // buses are not coupled, whatever their times
    assert.equal(units.T7, undefined);
    assert.equal(units.T8, undefined);
  }
  // standing at B, where they arrived together
  assert.equal(unitsAt('10:42').T5, unitsAt('10:42').T6);
  assert.ok(unitsAt('10:42').T5);
  // the RE14 has left, the RE28 still stands there: two trains
  assert.equal(unitsAt('10:45').T5, undefined);
  assert.equal(unitsAt('10:45').T6, undefined);
  // the U1 runs the same way at other times and belongs to nobody
  assert.equal(unitsAt('10:05').T1, undefined);
  // none of this is sent for a vehicle that is on its own
  assert.ok(!('unit' in JSON.parse(JSON.stringify(coupled.vehicles(at('10:05'), null)[0]))));
});

// One train cannot be at two places. Which of the delays its portions report counts for all of them:
test('of the delays reported for the portions of a coupled train, one counts for all', () => {
  const reported = (delay) => [delay, true];
  const carried = (delay) => [delay, false];
  // what is reported for the stop itself, before what is carried on from an earlier stop
  assert.equal(agreedDelay([carried(0), reported(180), carried(0), carried(0)]), 180);
  assert.equal(agreedDelay([carried(300), reported(0)]), 0);
  // the one that several have, before a larger one
  assert.equal(agreedDelay([reported(0), reported(0), reported(180)]), 0);
  assert.equal(agreedDelay([reported(180), reported(60), reported(60)]), 60);
  // no two the same, or as many of one as of the other: the largest
  assert.equal(agreedDelay([reported(60), reported(180), reported(120)]), 180);
  assert.equal(agreedDelay([reported(0), reported(180), reported(0), reported(180)]), 180);
  assert.equal(agreedDelay([reported(-60), reported(-120)]), -60);
  // nothing reported for the stop: the same among those carried on
  assert.equal(agreedDelay([carried(0), carried(0), carried(300)]), 0);
  assert.equal(agreedDelay([carried(null), carried(120)]), 120);
  // nothing known of any of them
  assert.equal(agreedDelay([carried(null), carried(null)]), null);
});

test('the portions of a coupled train stay together when the feed reports a delay for one of them only', async () => {
  const coupled = await importFeed(COUPLED, 'coupled.zip');
  const [re14, re28, bus] = ['T5', 'T6', 'T7'].map((id) => coupled.tripIndex.get(id));
  // The RE14 left A on time, and that is all the feed says about it. The RE28
  // is to reach B three minutes late and to leave it one minute late.
  const feed = decodeFeed(encodeFeed({
    timestamp: at('10:31'),
    tripUpdates: [
      { tripId: 'T5', startDate: DAY, stops: [{ seq: 0, stopId: 'A', dep: { delay: 0 } }] },
      { tripId: 'T6', startDate: DAY, stops: [{ seq: 1, stopId: 'B', arr: { delay: 180 }, dep: { delay: 60 } }] },
      { tripId: 'T7', startDate: DAY, stops: [{ seq: 1, stopId: 'B', arr: { delay: 180 } }] },
    ],
  }));
  const rt = buildRealtime(coupled, feed);
  const delays = rt.byDate.get(DAY);
  // on the way they share, both have what is reported for its ends: on time at A, three minutes late at B
  assert.deepEqual([delays.get(re14).depDelay[0], delays.get(re28).depDelay[0]], [0, 0]);
  assert.deepEqual([delays.get(re14).arrDelay[1], delays.get(re28).arrDelay[1]], [180, 180]);
  // from B on each goes its own way, with its own delays
  assert.deepEqual([delays.get(re14).depDelay[1], delays.get(re28).depDelay[1]], [0, 60]);
  // buses are not coupled: the other one, of which the feed says nothing, stays without
  assert.equal(delays.get(bus).arrDelay[1], 180);
  assert.ok(!delays.has(coupled.tripIndex.get('T8')));
  assert.equal(rt.matched, 3);

  // so they are at the same place all the way, and one unit
  for (const time of ['10:31', '10:36', '10:42']) {
    const [a, b] = ['T5', 'T6'].map((id) => coupled.vehicles(at(time), rt).find((v) => v.id === `${id}_${DAY}`));
    assert.deepEqual([a.lat, a.lon], [b.lat, b.lon], `${time}: at the same place`);
    assert.equal(a.delay, 180, `${time}: the RE14 with the delay that counts`);
    assert.equal(b.delay, 180);
    assert.ok(a.unit && a.unit === b.unit, `${time}: one unit`);
  }
  // they reach B at 10:43, not at 10:40: a minute before, both are still under way
  const [early] = coupled.vehicles(at('10:42'), rt).filter((v) => v.id === `T5_${DAY}`);
  assert.ok(early.lat < 49.5, `still south of B at ${early.lat}`);
  // and what the details of the RE14 say agrees with the map
  assert.equal(coupled.trip('T5', DAY, rt).stops[1].arrDelay, 180);

  // a portion the feed has no word on gets what the other says about the way they share, and nothing else
  const one = buildRealtime(coupled, decodeFeed(encodeFeed({ timestamp: at('10:31'), tripUpdates: [{ tripId: 'T6', startDate: DAY, stops: [{ seq: 1, stopId: 'B', arr: { delay: 120 }, dep: { delay: 120 } }] }] })));
  assert.deepEqual(one.byDate.get(DAY).get(re14).arrDelay, [null, 120, null]);
  assert.deepEqual(one.byDate.get(DAY).get(re14).depDelay, [null, null, null]);
  assert.equal(one.matched, 1);
});

test('trips after midnight belong to the previous service day', () => {
  const now = at('25:15', '20261002'); // Saturday 01:15 local time
  assert.equal(localDate(now), '20261003');
  const vehicles = timetable.vehicles(now, null);
  assert.deepEqual(vehicles.map((v) => v.id), ['T4_20261002']);
});

test('realtime delays shift positions and carry forward to later stops', () => {
  const feed = decodeFeed(
    encodeFeed({
      timestamp: at('10:05'),
      tripUpdates: [
        { tripId: 'T1', startDate: DAY, stops: [{ seq: 0, stopId: 'A', dep: { delay: 300, time: at('10:05') } }] },
        { tripId: 'T3', startDate: DAY, stops: [{ seq: 0, stopId: 'X', dep: { delay: 60 } }] },
      ],
      alerts: [
        { tripId: 'T1', text: 'Echtzeitdaten aufbereitet von GTFS.de, bereitgestellt von VAG Nürnberg' },
        { tripId: 'T1', text: 'Technische Störung am Zug' },
        { stopId: 'A', text: 'Aufzug außer Betrieb' },
      ],
    }),
    { wantTrip: (trip) => timetable.tripIndex.has(trip.tripId) },
  );
  assert.equal(feed.timestamp, at('10:05'));
  assert.equal(feed.tripUpdates.length, 1); // T3 is not part of the regional timetable

  const rt = buildRealtime(timetable, feed);
  assert.equal(rt.matched, 1);
  const t1 = timetable.tripIndex.get('T1');
  const delays = rt.byDate.get(DAY).get(t1);
  assert.deepEqual(delays.depDelay, [300, 300, 300]);
  assert.deepEqual(delays.arrDelay, [300, 300, 300]);

  // five minutes late: at 10:10 the train is where the schedule had it at 10:05
  const v = timetable.vehicles(at('10:10'), rt).find((x) => x.id === `T1_${DAY}`);
  assert.equal(v.delay, 300);
  const [lat] = positionAt(v.knots, at('10:10'));
  assert.ok(Math.abs(lat - 49.45) < 1e-6);
  // and it is still under way after its scheduled arrival at the terminus
  assert.ok(timetable.vehicles(at('10:23'), rt).some((x) => x.id === v.id));
  assert.ok(!timetable.vehicles(at('10:23'), null).some((x) => x.id === v.id));

  const trip = timetable.trip('T1', DAY, rt);
  // the gtfs.de note about where the data comes from is the source, not a note
  assert.equal(trip.source, 'VAG Nürnberg');
  assert.deepEqual(trip.notes, [{ title: null, text: 'Technische Störung am Zug', severity: null }]);
  assert.equal(trip.stops[1].depDelay, 300);
  assert.equal(trip.stops[0].station, 'SA');
  assert.equal(timetable.trip('T1', '20261005', rt), null); // does not run that day
  assert.equal(timetable.trip('T2', DAY, rt).source, null);
  assert.equal(timetable.trip('T1', DAY, null).source, null);

  const board = timetable.departures('SA', at('09:58'), rt);
  assert.deepEqual(board.notes, [{ title: null, text: 'Aufzug außer Betrieb', severity: null }]);
  assert.deepEqual(board.departures.map((d) => [d.line, d.to, d.planned, d.delay]), [['U1', 'Gamma, Endstation', at('10:00'), 300]]);
  // a terminus has no departures: T4 ends at A, T1 ends at C
  assert.deepEqual(timetable.departures('C', at('10:15'), rt).departures, []);
});

test('where two hours hold few departures, the board goes on with the next ones within a day', () => {
  const board = (station, time, options) => timetable.departures(station, at(time), null, options).departures.map((d) => [d.line, d.planned]);
  // The U1 leaves Alpha at ten every day: an hour after it, the next one is tomorrow's.
  assert.deepEqual(board('SA', '11:00'), [['U1', at('10:00', addDays(DAY, 1))]]);
  // Two minutes before it, that one is the board, and tomorrow's is further off than a day.
  assert.deepEqual(board('SA', '09:58'), [['U1', at('10:00')]]);
  // At Beta the two trains of the day follow, the ICE first, as they leave tomorrow.
  assert.deepEqual(board('B', '11:00').map(([line]) => line), ['ICE 5', 'U1']);
  // Only as far as the list is short: with two hours enough, nothing further off ...
  assert.deepEqual(board('B', '10:00', { least: 2 }).map(([line]) => line), ['ICE 5', 'U1']);
  assert.deepEqual(board('B', '10:00', { least: 1 }), board('B', '10:00', { least: 0 }));
  // ... and with fewer, up to that many and no more.
  assert.deepEqual(board('B', '10:10', { least: 2 }).map(([line, planned]) => [line, planned === at('10:12')]), [['U1', true], ['ICE 5', false]]);
  assert.deepEqual(board('B', '10:10', { least: 2, furthestS: 3600 }).map(([line]) => line), ['U1']);
});

test('a station has its lines with where each goes next, and a board of some of them (#164)', () => {
  // At Beta the U1 goes on to Gamma, the ICE to Fern Süd; the U1 at night (T4) does not call there.
  assert.deepEqual(timetable.directions('B'), [
    { mode: 'subway', line: 'U1', next: 'Gamma', to: timetable.departures('B', at('10:10'), null).departures[0].to, heading: 33, key: 'subway/u1~gamma' },
    { mode: 'longdistance', line: 'ICE 5', next: 'Fern Süd', to: 'Fern Süd', heading: 168, key: 'longdistance/ice-5~fern-sued' },
  ]);
  // (at a terminus nothing leaves; an unknown station is none)
  assert.deepEqual(timetable.directions('C').map((d) => d.key), ['subway/u1~alpha']);
  assert.equal(timetable.directions('nowhere'), null);
  const lines = (keys, time = '09:50') => timetable.departures('B', at(time), null, { lines: keys }).departures.map((d) => d.line);
  assert.deepEqual(lines([]), ['ICE 5', 'U1']);
  // a line both ways, one way, or the other line
  assert.deepEqual(lines(['subway/u1']), ['U1']);
  assert.deepEqual(lines(['subway/u1~gamma']), ['U1']);
  assert.deepEqual(lines(['longdistance/ice-5~fern-sued']), ['ICE 5']);
  // a direction it does not go, or a line of another kind: nothing, also not further off
  assert.deepEqual(lines(['subway/u1~alpha']), []);
  assert.deepEqual(lines(['bus/u1']), []);
  // (chosen before the limit: with one departure allowed, it is the chosen line, not the first to leave)
  assert.deepEqual(timetable.departures('B', at('09:50'), null, { lines: ['subway/u1'], limit: 1, least: 1 }).departures.map((d) => d.line), ['U1']);
  // the next ones within a day go by the choice as well
  assert.deepEqual(lines(['subway/u1'], '11:00'), ['U1']);
});

test('a station has every line that leaves it, with the next departure each way (#255)', () => {
  const linesAt = (station, time, date = DAY) => timetable.linesAt(station, at(time, date), null);
  const beta = linesAt('B', '09:50');
  // by kind, each with its operator, its place and its number, which names its address
  assert.deepEqual(beta.map(({ name, mode, agency }) => [name, mode, agency]), [['U1', 'subway', 'Testbetrieb'], ['ICE 5', 'longdistance', 'Testbetrieb']]);
  assert.deepEqual(beta.map((line) => [timetable.lines[line.index].name, line.at]), [['U1', timetable.lines[beta[0].index].place], ['ICE 5', timetable.lines[beta[1].index].place]]);
  // each way named by where its trips go from here, with the next departure of it as the board has it
  const board = timetable.departures('B', at('09:50'), null).departures;
  const first = (line) => board.find((dep) => dep.line === line);
  assert.deepEqual(beta.map((line) => line.ways), [[{ to: first('U1').to, departure: first('U1') }], [{ to: 'Fern Süd', departure: first('ICE 5') }]]);
  // the U1 from Gamma runs on Friday nights alone: on a Saturday none in the next 24 hours, on the Friday evening the one of that night
  assert.deepEqual(linesAt('C', '10:00').map((line) => line.ways), [[{ to: 'Alpha', departure: null }]]);
  assert.equal(linesAt('C', '23:00', '20261002')[0].ways[0].departure.planned, at('25:00', '20261002'));
  assert.equal(timetable.linesAt('nowhere', at('10:00'), null), null);
});

test('a station has, asked for, the departures after those it lists within the window, and each way those after its next (#364)', async () => {
  // three more U1 from Alpha by Beta to Gamma, at Beta at 10:42, 11:42 and 12:42
  const busy = await importFeed({
    'trips.txt': `${FEED['trips.txt']}R1,DAILY,T5\nR1,DAILY,T6\nR1,DAILY,T7\n`,
    'stop_times.txt': FEED['stop_times.txt'] + ['T5', 'T6', 'T7'].map((trip, i) => [
      `${trip},${10 + i}:30:00,${10 + i}:30:00,A,0,"Gamma, Endstation",,`,
      `${trip},${10 + i}:40:00,${10 + i}:42:00,B,1,"Gamma, Endstation",,`,
      `${trip},${10 + i}:50:00,${10 + i}:50:00,C,2,"Gamma, Endstation",,`,
    ].join('\n')).join('\n') + '\n',
  }, 'busy.zip');
  const times = (list) => list.map((dep) => [dep.line, dep.planned]);
  // of two listed, the U1 at 10:42 and 11:42 after them; the one at 12:42 is beyond two hours of 09:50
  const board = busy.departures('B', at('09:50'), null, { limit: 2, least: 1, later: true });
  assert.deepEqual(times(board.departures), [['ICE 5', at('10:05')], ['U1', at('10:12')]]);
  assert.deepEqual(times(board.later), [['U1', at('10:42')], ['U1', at('11:42')]]);
  // (not asked for: none; and of the lines chosen alone)
  assert.equal(busy.departures('B', at('09:50'), null, { limit: 2 }).later, undefined);
  assert.deepEqual(times(busy.departures('B', at('09:50'), null, { limit: 1, least: 1, later: true, lines: ['subway/u1'] }).later), [['U1', at('10:42')], ['U1', at('11:42')]]);
  assert.deepEqual(busy.departures('B', at('09:50'), null, { limit: 1, least: 1, later: true, lines: ['longdistance/ice-5'] }).later, []);
  // each way with its next departure, and where asked for, those after it within that time; else as before
  const ways = (laterS) => busy.linesAt('B', at('09:50'), null, laterS ? { laterS } : {}).map((line) => line.ways.map((way) => [way.departure.planned, way.later?.map((dep) => dep.planned)]));
  assert.deepEqual(ways(7200), [[[at('10:12'), [at('10:42'), at('11:42')]]], [[at('10:05'), []]]]);
  assert.deepEqual(ways(0), [[[at('10:12'), undefined]], [[at('10:05'), undefined]]]);
  assert.deepEqual(busy.linesAt('B', at('09:50'), null), busy.linesAt('B', at('09:50'), null, { laterS: 0 }));
});

test('a line has its stops in each direction, and its vehicles between them (#256)', async () => {
  const u1 = timetable.lines.findIndex((line) => line.name === 'U1');
  const trip = (id) => timetable.tripIndex.get(id);
  const names = (way) => way.stops.map((stop) => stop.name);
  // (each stop with its address, #288)
  const pathOf = (s) => new Addresses(timetable).stopAddress(s);
  // T1 from Alpha by Beta to Gamma, T4 back to Alpha on Friday nights: two ways, the busier first, each named by its destination
  const beta = timetable.departures('B', at('09:50'), null).departures.find((dep) => dep.line === 'U1').to;
  const [there, back] = timetable.lineStops(u1, [], pathOf);
  assert.deepEqual([there.to, names(there), back.to, names(back)], [beta, ['Alpha', 'Beta, Markt', 'Gamma'], 'Alpha', ['Gamma', 'Alpha']]);
  assert.deepEqual(there.stops[0], { id: 'SA', name: 'Alpha', town: null, path: 'stop/alpha', modes: ['subway'], lat: 49.4, lon: 11, start: false, end: false });
  assert.deepEqual([timetable.wayOfTrip(u1, trip('T1')), timetable.wayOfTrip(u1, trip('T4'))], [0, 1]);
  // at 10:15 T1 has left Beta at 10:12 for Gamma at 10:20: three eighths of the way
  const vehicles = timetable.vehicles(at('10:15'), null).filter((v) => v.lineIndex === u1);
  // and where it will be when: at Gamma from 10:20, its end
  assert.deepEqual(timetable.lineStops(u1, vehicles, pathOf)[0].vehicles, [{ id: `T1_${DAY}`, to: beta, delay: null, warnings: [], branch: null, from: 1, until: 2, come: 0.38, track: [at('10:12'), 1, at('10:20'), 2, at('10:20'), 2] }]);
  assert.deepEqual(timetable.lineVehicles(u1, vehicles, pathOf).ways, timetable.lineStops(u1, vehicles, pathOf));

  // A short run from Beta, and one that leaves the line after Beta for Delta: Beta is where a share of the trips
  // start (one of four), and Delta is on a branch after it.
  const files = {
    'stops.txt': `${FEED['stops.txt']}Delta,,D,49.55,11.20,,\r\n`,
    'trips.txt': `${FEED['trips.txt']}R1,DAILY,T5\nR1,DAILY,T6\nR1,DAILY,T7\n`,
    'stop_times.txt': `${FEED['stop_times.txt']}${[
      'T5,11:10:00,11:12:00,B,1,Gamma,,', 'T5,11:20:00,11:20:00,C,2,Gamma,,',
      'T6,12:00:00,12:00:00,A,0,Delta,,', 'T6,12:10:00,12:12:00,B,1,Delta,,', 'T6,12:20:00,12:20:00,D,2,Delta,,',
      'T7,13:00:00,13:00:00,A,0,Gamma,,', 'T7,13:10:00,13:12:00,B,1,Gamma,,', 'T7,13:20:00,13:20:00,C,2,Gamma,,',
    ].join('\n')}\n`,
  };
  const more = await importFeed(files, 'branch.zip');
  const line = more.lines.findIndex((one) => one.name === 'U1');
  const morePathOf = (s) => new Addresses(more).stopAddress(s);
  const [way] = more.lineStops(line, [], morePathOf);
  assert.deepEqual([names(way), way.stops.map((stop) => [stop.start, stop.end])], [['Alpha', 'Beta, Markt', 'Gamma'], [[false, false], [true, false], [false, false]]]);
  assert.deepEqual(way.branches, [{ after: 1, before: null, stops: [{ id: 'D', name: 'Delta', town: null, path: 'stop/delta', modes: ['subway'], lat: 49.55, lon: 11.2 }] }]);
  // T6 between Beta and Delta: from the line onto the branch
  const onBranch = more.lineStops(line, more.vehicles(at('12:16'), null).filter((v) => v.lineIndex === line), morePathOf)[0].vehicles;
  assert.deepEqual(onBranch.map(({ id, branch, from, until, come }) => [id, branch, from, until, come]), [[`T6_${DAY}`, 0, -1, 0, 0.5]]);
});

test('alerts are shown only during their active periods', () => {
  const feed = decodeFeed(encodeFeed({
    timestamp: 1,
    alerts: [
      { tripId: 'T1', text: 'always' },
      { tripId: 'T1', text: 'in the morning', periods: [{ start: at('06:00'), end: at('12:00') }] },
      { tripId: 'T1', text: 'in the evening and from tomorrow', periods: [{ start: at('20:00'), end: at('22:00') }, { start: at('24:00') }] },
      { stopId: 'A', text: 'until noon', periods: [{ end: at('12:00') }] },
    ],
  }));
  const t1 = timetable.tripIndex.get('T1');
  const sa = timetable.stopIndex.get('SA');
  const notes = (now) => {
    const rt = buildRealtime(timetable, feed, now);
    return [rt.tripNotes.get(t1), rt.stationNotes.get(sa) ?? []].map((list) => list.map((note) => note.text));
  };
  assert.deepEqual(notes(at('05:00')), [['always'], ['until noon']]);
  assert.deepEqual(notes(at('06:00')), [['always', 'in the morning'], ['until noon']]);
  assert.deepEqual(notes(at('12:00')), [['always'], []]);
  assert.deepEqual(notes(at('21:00')), [['always', 'in the evening and from tomorrow'], []]);
  assert.deepEqual(notes(at('23:00')), [['always'], []]);
  assert.deepEqual(notes(at('30:00')), [['always', 'in the evening and from tomorrow'], []]);
});

test('a note is the text of an alert, and its headline where that says something else', () => {
  const notes = (...alerts) => {
    const feed = decodeFeed(encodeFeed({ timestamp: 1, alerts: alerts.map((alert) => ({ tripId: 'T1', ...alert })) }));
    return (buildRealtime(timetable, feed).tripNotes.get(timetable.tripIndex.get('T1')) ?? []).map(({ title, text }) => ({ title, text }));
  };
  assert.deepEqual(
    notes(
      { text: 'Niederflur' },
      { title: 'WLAN verfügbar', text: 'WLAN verfügbar' },
      { title: 'Umleitung wegen Bauarbeiten' },
      { title: 'Haltestelle Burg entfällt', text: 'Bis Sonntag wird die Haltestelle Burg nicht bedient.' },
    ),
    [
      { title: null, text: 'Niederflur' },
      { title: null, text: 'WLAN verfügbar' },
      { title: null, text: 'Umleitung wegen Bauarbeiten' },
      { title: 'Haltestelle Burg entfällt', text: 'Bis Sonntag wird die Haltestelle Burg nicht bedient.' },
    ],
  );
  // The lines of a text stay, the room operators leave around them does not; a headline is one line.
  assert.deepEqual(
    notes({ title: ' Linie 345:\n Umleitung ', text: '\n\n   \n        \nLinie 345: \r\n\u00a0Die Linie wird umgeleitet.\n \n \n\n  Dauer: bis Januar\u00a0\n' }),
    [{ title: 'Linie 345: Umleitung', text: 'Linie 345:\nDie Linie wird umgeleitet.\n\nDauer: bis Januar' }],
  );
  assert.deepEqual(notes({ title: 'Bus hält   nicht', text: 'Bus hält\nnicht' }), [{ title: null, text: 'Bus hält\nnicht' }]);
  // the same note twice is one; the same text under another headline is another
  assert.deepEqual(
    notes({ title: 'A', text: 'gesperrt' }, { title: 'A', text: 'gesperrt' }, { title: 'B', text: 'gesperrt' }).map((note) => note.title),
    ['A', 'B'],
  );
  // an alert that says nothing is no note
  assert.deepEqual(notes({ text: ' \n ' }, { title: '', text: '' }), []);
  assert.deepEqual(notes({ title: 'Nur die Überschrift', text: ' \n' }), [{ title: null, text: 'Nur die Überschrift' }]);
});

test('a note says how serious the feed takes it, and what warns comes first', () => {
  const feed = decodeFeed(encodeFeed({
    timestamp: 1,
    alerts: [
      { tripId: 'T1', text: 'Niederflur', severity: 2 },
      { tripId: 'T1', text: 'WLAN verfügbar' },
      { tripId: 'T1', text: 'Verspätetes Personal aus vorheriger Fahrt', severity: 3 },
      { tripId: 'T1', text: 'Barrierefreies Fahrzeug', severity: 1 },
      { tripId: 'T1', text: 'Reparatur an der Strecke', severity: 4 },
      { tripId: 'T1', text: 'Polizeieinsatz', severity: 3 },
      // a level the feed may come to know one day: no warning as long as nobody knows what it means
      { tripId: 'T1', text: 'Etwas Neues', severity: 9 },
      { stopId: 'A', text: 'Aufzug außer Betrieb', severity: 2 },
      { stopId: 'A', text: 'Bahnsteig gesperrt', severity: 3 },
    ],
  }));
  const rt = buildRealtime(timetable, feed);
  const said = (notes) => notes.map((note) => [note.text, note.severity]);
  // the most severe first, then the other warnings, then the rest, each kind in the order of the feed
  assert.deepEqual(said(rt.tripNotes.get(timetable.tripIndex.get('T1'))), [
    ['Reparatur an der Strecke', 'severe'],
    ['Verspätetes Personal aus vorheriger Fahrt', 'warning'],
    ['Polizeieinsatz', 'warning'],
    ['Niederflur', 'info'],
    ['WLAN verfügbar', null],
    ['Barrierefreies Fahrzeug', null],
    ['Etwas Neues', null],
  ]);
  assert.deepEqual(said(rt.stationNotes.get(timetable.stopIndex.get('SA'))), [['Bahnsteig gesperrt', 'warning'], ['Aufzug außer Betrieb', 'info']]);
  // and so they are handed out
  assert.deepEqual(said(timetable.trip('T1', DAY, rt).notes).slice(0, 2), [['Reparatur an der Strecke', 'severe'], ['Verspätetes Personal aus vorheriger Fahrt', 'warning']]);
  // A board says of each departure what is wrong with its trip, and nothing else of the trip's notes.
  assert.deepEqual(
    timetable.departures('SA', at('09:58'), rt).departures.map((d) => [d.line, said(d.warnings)]),
    [['U1', [['Reparatur an der Strecke', 'severe'], ['Verspätetes Personal aus vorheriger Fahrt', 'warning'], ['Polizeieinsatz', 'warning']]]],
  );
  assert.deepEqual(timetable.departures('SA', at('09:58'), null).departures.map((d) => d.warnings), [[]]);
});

test('negative delays, skipped stops, cancellations and stale updates', () => {
  const decode = (tripUpdates) => buildRealtime(timetable, decodeFeed(encodeFeed({ timestamp: 1, tripUpdates })));
  const t1 = timetable.tripIndex.get('T1');
  const t2 = timetable.tripIndex.get('T2');

  // early at B (negative int32 on the wire), then NO_DATA at C
  let rt = decode([{ tripId: 'T1', startDate: DAY, stops: [{ seq: 1, stopId: 'B', arr: { delay: -90 }, dep: { delay: -30 } }, { seq: 2, stopId: 'C', rel: 2 }] }]);
  let delays = rt.byDate.get(DAY).get(t1);
  assert.deepEqual(delays.arrDelay, [null, -90, null]);
  assert.deepEqual(delays.depDelay, [null, -30, null]);

  // the ICE skips B: it still runs, but B is flagged
  rt = decode([{ tripId: 'T2', startDate: DAY, stops: [{ seq: 0, stopId: 'X', dep: { delay: 120 } }, { seq: 1, stopId: 'B', rel: 1 }] }]);
  delays = rt.byDate.get(DAY).get(t2);
  assert.deepEqual([...delays.skipped], [0, 1, 0]);
  assert.equal(delays.cancelled, false);
  assert.deepEqual(delays.arrDelay, [120, 120, 120]);
  assert.equal(timetable.departures('B', at('09:59'), rt).departures.find((d) => d.line === 'ICE 5').cancelled, true);

  // every stop skipped = cancelled: no vehicle on the map
  rt = decode([{ tripId: 'T1', startDate: DAY, stops: [0, 1, 2].map((seq) => ({ seq, stopId: 'ABC'[seq], rel: 1 })) }]);
  assert.equal(rt.byDate.get(DAY).get(t1).cancelled, true);
  assert.ok(!timetable.vehicles(at('10:05'), rt).some((v) => v.id === `T1_${DAY}`));

  // update from another timetable version (stop does not match) or for a day without service: ignored
  rt = decode([
    { tripId: 'T1', startDate: DAY, stops: [{ seq: 0, stopId: 'C', dep: { delay: 60 } }] },
    { tripId: 'T1', startDate: '20261005', stops: [{ seq: 0, stopId: 'A', dep: { delay: 60 } }] },
  ]);
  assert.equal(rt.matched, 0);
});
