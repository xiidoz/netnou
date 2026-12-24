// The day of a stop (#436): from when to when something leaves it, alone and
// with the stops close by, where that goes on past midnight or at any hour;
// and the line below its name that says so.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { t as translate } from '../public/i18n.js';
import de from '../public/locales/de.js';
import en from '../public/locales/en.js';
import { stopToday, toHtml } from '../public/panel.js';
import { Area } from '../server/lib/area.js';
import { readDataset, writeDataset } from '../server/lib/dataset.js';
import { facts, spanOf, stopSpan } from '../server/lib/facts.js';
import { buildDataset } from '../server/lib/importer.js';
import { serviceDayStart, setTimeZone } from '../server/lib/time.js';
import { Timetable } from '../server/lib/timetable.js';
import { makeZip } from './helpers.js';

const MONDAY = '20261116';
const TUESDAY = '20261117';
const s = (hhmm) => +hhmm.split(':')[0] * 3600 + +hhmm.split(':')[1] * 60;
const at = (day, hhmm) => serviceDayStart(day) + s(hhmm);

// when something leaves each of the stops, every day: a main station that is
// quiet from 1:16 to 4:39, a bus station with a coach at least every two
// hours, and a stop of a night line that a school bus calls at too
const LEAVES = {
  H: ['4:39', '6:00', '8:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00', '22:00', '24:30', '25:16'],
  O: ['0:15', '2:05', '3:30', '5:15', '7:15', '9:15', '11:15', '13:15', '15:10', '17:00', '19:00', '21:00', '22:45'],
  N: ['2:20', '7:00', '11:30', '21:30', '23:00'],
};
let dir;
let timetable;

before(async () => {
  setTimeZone('Europe/Berlin');
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'netnou-stop-day-'));
  const trips = Object.entries(LEAVES).flatMap(([stop, times]) => times.map((time, i) => ({ stop, id: `${stop}${i}`, time })));
  const clock = (time, more = 0) => { const m = s(time) / 60 + more; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`; };
  const zipPath = path.join(dir, 'feed.zip');
  fs.writeFileSync(zipPath, makeZip({
    'agency.txt': 'agency_id,agency_name,agency_url,agency_timezone\n1,Teststadtwerke,https://example.org,Europe/Berlin\n',
    'stops.txt': 'stop_id,stop_name,stop_lat,stop_lon\nH,Hauptbahnhof,49.42,11.00\nO,Omnibusbahnhof,49.4215,11.00\nN,Nachtweg,49.43,11.00\nZ,Ziel,49.47,11.00\n',
    'routes.txt': 'route_id,agency_id,route_short_name,route_type\nH,1,1,0\nO,1,2,3\nN,1,3,3\n',
    'trips.txt': `route_id,service_id,trip_id,trip_headsign\n${trips.map(({ stop, id }) => `${stop},D,${id},Ziel`).join('\n')}\n`,
    'calendar.txt': 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nD,1,1,1,1,1,1,1,20261109,20261204\n',
    'stop_times.txt': `trip_id,arrival_time,departure_time,stop_id,stop_sequence\n${trips.map(({ stop, id, time }) => `${id},${clock(time)},${clock(time)},${stop},0\n${id},${clock(time, 9)},${clock(time, 9)},Z,1`).join('\n')}\n`,
  }));
  const file = path.join(dir, 'feed.dataset');
  writeDataset(file, await buildDataset({ zipPath, area: Area.fromBbox([49.3, 10.8, 49.7, 11.3]) }));
  timetable = new Timetable(readDataset(file));
});

after(() => fs.rmSync(dir, { recursive: true, force: true }));

const station = (id) => timetable.stopIndex.get(id);

test('a day goes around its longest pause, but does not end the next day later than in the morning', () => {
  // (a night line, and one that runs on past midnight)
  assert.deepEqual(spanOf(['23:30', '0:30', '2:30', '4:30'].map(s)), { first: s('23:30'), last: s('28:30') });
  assert.deepEqual(spanOf(['4:39', '8:00', '12:00', '17:00', '22:00', '1:16'].map(s)), { first: s('4:39'), last: s('25:16') });
  assert.deepEqual(spanOf(['23:30', '1:30', '3:30', '5:30', '7:30'].map(s)), { first: s('23:30'), last: s('31:30') });
  // (its longest pause from 11:30 to 21:30: what leaves at 11:30 is of this day, not the end of one that begins at 21:30)
  assert.deepEqual(spanOf(LEAVES.N.map(s)), { first: s('7:00'), last: s('26:20') });
  // (a morning, and an afternoon that goes on past midnight: the midday between them is not its end, however long)
  assert.deepEqual(spanOf(['6:36', '9:36', '12:00', '14:30', '17:00', '19:30', '22:00', '0:42', '2:12', '3:42'].map(s)), { first: s('6:36'), last: s('27:42') });
  assert.deepEqual(spanOf(['5:57', '7:03', '8:54', '15:35', '19:13', '23:20', '0:13'].map(s)), { first: s('5:57'), last: s('24:13') });
  // (the night buses of a weekend, until its morning begins)
  assert.deepEqual(spanOf([...['0:37', '1:37', '2:37', '3:37', '4:37', '5:37'], ...['8:33', '10:03', '12:03', '14:03', '16:03', '18:03', '20:03', '22:03']].map(s)), { first: s('8:33'), last: s('29:37') });
});

test('a stop with no pause of more than two hours is served around the clock, its day from midnight to midnight', () => {
  assert.deepEqual(stopSpan(LEAVES.O.map(s)), { first: s('0:15'), last: s('22:45'), allDay: true });
  // (however the feed writes what leaves after midnight)
  assert.deepEqual(stopSpan(LEAVES.O.map((time) => s(time) + (s(time) < s('4:00') ? 86400 : 0))), { first: s('0:15'), last: s('22:45'), allDay: true });
  // (a minute more, by night or by day, and across midnight)
  const without = (...gone) => LEAVES.O.filter((time) => !gone.includes(time)).map(s);
  assert.equal(stopSpan([...without('13:15'), s('13:16')]).allDay, false);
  assert.equal(stopSpan(without('0:15')).allDay, false);
  assert.deepEqual(stopSpan(LEAVES.H.map(s)), { first: s('4:39'), last: s('25:16'), allDay: false });
  assert.equal(stopSpan([]), null);
});

test('the stop served around the clock counts what leaves on the date it is, not the day before until noon', () => {
  const known = facts(timetable).stop(station('O'), at(TUESDAY, '10:00'));
  assert.deepEqual([known.date, known.allDay], [TUESDAY, true]);
  assert.deepEqual([known.first, known.last], [at(TUESDAY, '0:15'), at(TUESDAY, '22:45')]);
  // (one that is quiet at night: yesterday's day until its last departure has left, as before)
  const main = (when) => facts(timetable).stop(station('H'), when);
  assert.deepEqual([main(at(TUESDAY, '1:00')).date, main(at(TUESDAY, '1:20')).date], [MONDAY, TUESDAY]);
  assert.deepEqual([main(at(TUESDAY, '10:00')).first, main(at(TUESDAY, '10:00')).last, main(at(TUESDAY, '10:00')).allDay], [at(TUESDAY, '4:39'), at(TUESDAY, '25:16'), false]);
});

test('a stop and those close by are read once from all that leaves them, not put together from the day of each', () => {
  const together = (ids, when = at(TUESDAY, '10:00')) => facts(timetable).stops(ids.map(station), when);
  // (the main station and the bus station: something leaves at any hour)
  const both = together(['H', 'O']);
  assert.deepEqual([both.date, both.allDay, both.lines.size], [TUESDAY, true, 2]);
  // (the main station and the stop of the night line: the pause from 2:20 to 4:39 is the longest of both)
  const night = together(['H', 'N']);
  assert.deepEqual([night.first, night.last, night.allDay], [at(TUESDAY, '4:39'), at(TUESDAY, '26:20'), false]);
  // (their day is one: at 2:00, with the night line's 2:20 still to come, it is Monday's for both)
  const late = together(['H', 'N'], at(TUESDAY, '2:00'));
  assert.deepEqual([late.date, late.lines.size, late.last], [MONDAY, 2, at(MONDAY, '26:20')]);
  // never longer than a day, whichever of them are together
  for (const ids of [['H'], ['O'], ['N'], ['H', 'O'], ['O', 'H'], ['H', 'N'], ['N', 'O'], ['N', 'H', 'O']]) {
    const { first, last } = together(ids);
    assert.ok(first <= last && last - first < 86400, `${ids}: ${first} to ${last}`);
  }
});

test('the line below the name of a stop served around the clock says that, instead of a first and a last departure', () => {
  const context = (texts, lang) => ({ t: (key, params) => translate(key, params, texts), lang, time: (epoch) => new Date(epoch * 1000 + 3600e3).toISOString().slice(11, 16), now: at(TUESDAY, '10:00') });
  const today = { date: TUESDAY, first: at(TUESDAY, '0:15'), last: at(TUESDAY, '22:45'), lines: 38, all: 38, allDay: true };
  assert.equal(toHtml(stopToday(today, context(en, 'en'))), '<p class="facts">38 lines run today, around the clock</p>');
  assert.equal(toHtml(stopToday({ ...today, nearby: true }, context(en, 'en'))), '<p class="facts">38 lines run here and nearby today, around the clock</p>');
  assert.equal(toHtml(stopToday({ ...today, lines: 30 }, context(de, 'de'))), '<p class="facts">30 von 38 Linien fahren heute, rund um die Uhr</p>');
});
