// The addresses of stops, lines (#37) and trips (#178), written and read by
// public/address.js, as the timetable has them now. What an address names
// is found again in a later timetable by what stays the same in it, which
// the ids of the feed do not: a stop by its name and its town, and by a
// number where stops of the name are more than one in a town, a line by its
// operator, its kind and its name, and by its place where lines of that
// name are in places apart, a trip by its line and where and when it starts.

import fs from 'node:fs';
import { linePath, slug, stopName, stopPath, stopPathAt, tripPath } from '../../public/address.js';
import { commaOf, isolatedEach, listedIn, plainLocale, t } from '../../public/i18n.js';
import { connectionDescription, connectionTitle } from '../../public/panel.js';
import { townToShow } from '../../public/stops.js';
import { codeOf, lineCode, readCode, shortOf, writeCode } from './connection-code.js';
import { facts } from './facts.js';
import { addDays, localClock, localDate, momentOf, serviceDayStart, timeZone, weekday } from './time.js';
import { MODES } from './timetable.js';

// A stop of the name of an address with a place, as addresses were written
// before #288, is taken up to this far from it. Of the stations of January,
// October had one of the same name at the very same place in 47.6 % of the
// cases, within 10 m in 80 %, within 1 km in 94.1 % (measured for #105).
const SAME_NAME_M = 1000;
// Stops of one name in one town are told apart by numbers in their
// addresses, /2 and on (#288): those further apart than the platforms of one
// stop (#299). A stop keeps its number from one timetable to the next where
// one of the name stands within this far of where it stood.
const KEPT_NUMBER_M = 300;
// (what is kept of the numbers, stop-numbers.json: raised when that changes)
const NUMBERS_VERSION = 1;
// Else a stop of any name this near the place: renamed, 1.6 % of them.
const RENAMED_M = 10;
// The kinds of transport among which a line's kind may change from one feed to
// the next: those that run on rails (#302), and buses, of which one is a
// long-distance bus while a trip of it goes far (coaches.js).
const FAMILIES = [['subway', 'tram', 'suburban', 'regional', 'longdistance', 'cable'], ['bus', 'coach']];
// The lines of a stop that its description names, the busiest first.
const NAMED_LINES = 6;
// (stations are kept in cells of this many degrees, to find those near a place)
const CELL = 0.001;
// A connection (#430) may have a ride planned to leave before the ride to it
// comes in: one catches it only because it runs late, by this much at most.
const CAUGHT_LATE_S = 3 * 3600;

const M_PER_DEG = 111_320;
const metres = (lat1, lon1, lat2, lon2) => Math.hypot((lon2 - lon1) * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180), lat2 - lat1) * M_PER_DEG;
// (a cell as one number: its column is less than 2 ** 19 either way)
const cellAt = (row, column) => row * 2 ** 20 + column;
const cellOf = (lat, lon) => cellAt(Math.floor(lat / CELL), Math.floor(lon / CELL));
// (line names as people count them: 5, 7, 8, 11 and U1, U2)
const byName = new Intl.Collator('de', { numeric: true }).compare;

/** The first place in `order` whose value, as `value` has it, is not below `wanted`: found by halving. */
function firstAt(order, value, wanted) {
  let low = 0;
  let high = order.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (value(order[middle]) < wanted) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Those in `order` whose value, as `value` has it, is `wanted`: [numbers], in that order. */
function allAt(order, value, wanted) {
  const found = [];
  for (let k = firstAt(order, value, wanted); k < order.length && value(order[k]) === wanted; k++) found.push(order[k]);
  return found;
}

/** Numbers 0 to values.length - 1 in the order of their values, and of the numbers where those are the same. */
const orderOf = (values) => Int32Array.from(values.keys()).sort((a, b) => (values[a] < values[b] ? -1 : values[a] > values[b] ? 1 : a - b));

const round5 = (value) => Math.round(value * 1e5) / 1e5;

/**
 * The numbers of the stops of a name in a town (#288), kept from one
 * timetable to the next in the data directory, as stop-numbers.json:
 * { version, names: { <name in the address>: [[latitude, longitude,
 * number], …] } }. Without the file (a new instance, or one whose data was
 * deleted) they are given anew, in the order of their places, as they were
 * where no stop of the name has come or gone. Without a path they are kept
 * in memory alone.
 */
export class KeptNumbers {
  constructor(file = null) {
    this.file = file;
    this.names = null;
  }

  /** What is kept: { <name>: [[latitude, longitude, number], …] }. */
  read() {
    if (this.names) return this.names;
    this.names = {};
    if (!this.file) return this.names;
    try {
      const kept = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (kept?.version !== NUMBERS_VERSION || typeof kept.names !== 'object' || kept.names === null) return this.names;
      for (const [name, entries] of Object.entries(kept.names)) {
        const valid = Array.isArray(entries) ? entries.filter((entry) => Array.isArray(entry) && entry.length === 3 && entry.every(Number.isFinite) && Number.isInteger(entry[2]) && entry[2] > 0) : [];
        if (valid.length) this.names[name] = valid;
      }
    } catch {
      // (none yet, or not to be read: given anew)
    }
    return this.names;
  }

  /** Keeps these instead; a file that cannot be written leaves them in memory. */
  write(names) {
    this.names = names;
    if (!this.file) return;
    try {
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ version: NUMBERS_VERSION, names }));
      fs.renameSync(tmp, this.file);
    } catch {
      // (the next timetable tries again)
    }
  }
}

export class Addresses {
  /**
   * @param timetable a Timetable: its stations, lines and trips
   * @param kept the numbers of stops kept from the timetable before (KeptNumbers)
   * @param before the Addresses of the timetable before, where the server has
   *   it still: of a name that more stops have now, the one that had it alone
   *   keeps it. Let go of once the stations are indexed.
   */
  constructor(timetable, kept = new KeptNumbers(), before = null) {
    this.timetable = timetable;
    this.kept = kept;
    this.before = before;
    // The lines of each address without a place, the busiest first (as in the
    // list of the search: a line without a stop in the area is not there).
    // Those of a name in places apart (#152), or of names an address writes
    // alike, have the middle of their stations in theirs, to two decimals
    // (about 1 km), or to four where two would be the same.
    this.lines = new Map();
    timetable.lines.forEach((line, i) => {
      if (line.stops > 0) this.lines.set(linePath(line), [...(this.lines.get(linePath(line)) ?? []), i]);
    });
    // A bus the timetable gives as a tram or a U-Bahn (#358), by the address it would have of that kind, where no
    // line of that kind has it: the busiest first.
    this.listedLines = new Map();
    timetable.lines.forEach((line, i) => {
      for (const mode of (line.stops > 0 && line.listed?.modes) || []) {
        const path = linePath({ ...line, mode });
        if (!this.lines.has(path)) this.listedLines.set(path, [...(this.listedLines.get(path) ?? []), i]);
      }
    });
    for (const numbers of this.listedLines.values()) numbers.sort((a, b) => timetable.lines[b].trips - timetable.lines[a].trips || a - b);
    this.places = new Map(); // line number → the place in its address
    for (const numbers of this.lines.values()) {
      numbers.sort((a, b) => timetable.lines[b].trips - timetable.lines[a].trips || a - b);
      if (numbers.length < 2) continue;
      const written = (digits) => numbers.map((i) => timetable.lines[i].place.map((value) => value.toFixed(digits)).join(','));
      const places = new Set(written(2)).size === numbers.length ? written(2) : written(4);
      numbers.forEach((i, k) => this.places.set(i, places[k]));
    }
  }

  /** Station number i as its address names it: { name, town }, town null where none is known. */
  stationNamed(i) {
    const { stations, towns, stationTown } = this.timetable;
    return { name: stations[i].name, town: towns?.[stationTown?.[i]]?.name ?? null };
  }

  /** The name of station number i in addresses: its own, with its town where it does not say it (stopName). */
  keyOf(i) {
    return stopName(this.stationNamed(i));
  }

  /** Of stations named alike the busiest, of as busy ones the southernmost. */
  firstOf(numbers) {
    const { stations, stationService } = this.timetable;
    const service = (i) => stationService?.[i] ?? 0;
    const before = (a, b) => service(a) > service(b) || (service(a) === service(b) && (stations[a].lat < stations[b].lat || (stations[a].lat === stations[b].lat && stations[a].lon < stations[b].lon)));
    return numbers.reduce((first, i) => (before(i, first) ? i : first));
  }

  /**
   * The stations in the order of the names in their addresses (keyed), and
   * where stations have one name: those of a town other than that of the
   * busiest of them with that town after the name (renamed, and the other
   * way round byName), with its district where towns of that name are
   * among them; and the stations of one name in a town numbered (numbers,
   * 0 for none), as they were in the timetable before (KeptNumbers), else
   * along the line on which they lie apart. In all of Germany a few hundred
   * stations have their town after their name or a number. With them the
   * number by which the address of a connection has each (codes, #477). Lists
   * of numbers, 3.5 MB for the quarter of a million of all of Germany, where a
   * map of the names would take more than 100. Made when a stop is first looked
   * for or written, in a second for all of Germany: the lines need none of it.
   */
  indexStations() {
    if (this.keyed) return;
    const { stations, towns, stationTown } = this.timetable;
    const keys = stations.map((_, i) => this.keyOf(i));
    this.keyed = orderOf(keys);
    const groups = []; // the stations of each name that more than one have
    for (let k = 0; k < this.keyed.length; ) {
      let end = k + 1;
      while (end < this.keyed.length && keys[this.keyed[end]] === keys[this.keyed[k]]) end++;
      if (end - k > 1) groups.push([...this.keyed.subarray(k, end)]);
      k = end;
    }
    // In several towns: the name with the town after it, or its district where towns of one name are among them.
    const townOf = (i) => stationTown?.[i] ?? -1;
    this.renamed = new Map();
    this.byName = new Map();
    for (const numbers of groups) {
      const home = townOf(this.firstOf(numbers));
      const others = [...new Set(numbers.map(townOf))].filter((town) => town >= 0 && town !== home);
      if (!others.length) continue;
      const shared = (town) => [home, ...others].some((other) => other >= 0 && other !== town && towns[other].name === towns[town].name);
      for (const i of numbers) {
        const town = townOf(i);
        if (town < 0 || town === home) continue;
        const name = `${keys[i]}-${slug(shared(town) && towns[town].district ? towns[town].district : towns[town].name)}`;
        this.renamed.set(i, name);
        this.byName.set(name, [...(this.byName.get(name) ?? []), i]);
      }
    }
    // Of one name in a town: numbered, also where a name had several stops before.
    const nameOf = (i) => this.renamed.get(i) ?? keys[i];
    const plain = (name) => allAt(this.keyed, (i) => keys[i], name).filter((i) => !this.renamed.has(i));
    const members = new Map();
    for (const numbers of groups) for (const i of numbers) members.set(nameOf(i), [...(members.get(nameOf(i)) ?? []), i]);
    const kept = this.kept.read();
    for (const name of [...this.byName.keys(), ...Object.keys(kept)]) {
      const all = [...new Set([...(members.get(name) ?? []), ...plain(name), ...(this.byName.get(name) ?? [])])];
      if (all.length) members.set(name, all);
    }
    this.numbers = new Uint16Array(stations.length);
    const next = {};
    for (const [name, list] of members) {
      const numbered = this.numbered(list, kept[name] ?? [], name);
      if (!numbered) continue;
      for (const [i, number] of numbered.numbers) this.numbers[i] = number;
      next[name] = numbered.entries;
    }
    for (const [name, entries] of Object.entries(kept)) if (!(name in next)) next[name] = entries;
    if (JSON.stringify(next) !== JSON.stringify(kept)) this.kept.write(next);
    this.before = null;
    this.codes = Float64Array.from(keys, (_, i) => codeOf(stopPath(nameOf(i), this.numbers[i] || 1)));
  }

  /** The stations whose addresses have that name: of its own, and with a town after it (renamed). */
  withName(name) {
    this.indexStations();
    return [...allAt(this.keyed, (i) => this.keyOf(i), name).filter((i) => !this.renamed.has(i)), ...(this.byName.get(name) ?? [])];
  }

  /**
   * Of these stations, the one that stands within KEPT_NUMBER_M of the stop
   * that had that name alone in the timetable before (before), the nearest;
   * undefined where none does, or the timetable before is not known.
   */
  hadAlone(list, name) {
    if (!this.before) return undefined;
    const { stations } = this.timetable;
    const old = this.before.timetable.stations;
    const alone = this.before.withName(name).filter((j) => !this.before.numbers[j]);
    let found;
    let nearest = KEPT_NUMBER_M;
    for (const i of list) {
      for (const j of alone) {
        const away = metres(stations[i].lat, stations[i].lon, old[j].lat, old[j].lon);
        if (away <= nearest) [found, nearest] = [i, away];
      }
    }
    return found;
  }

  /**
   * The numbers of the stations of one name in a town: each that stands
   * within KEPT_NUMBER_M of where one stood in the timetable before has its
   * number, nearest first; the others have numbers that none of the name had,
   * along the line on which they lie apart (from the south or from the west):
   * so none takes the number of another, and a stop that is gone gets its
   * own again when it comes back. Where none was kept, the busiest has the
   * name alone: it is as a rule the stop that had it, alone of its name,
   * before. Null for a stop alone of its name, which has none.
   * @param list the station numbers
   * @param before [[latitude, longitude, number], …] as KeptNumbers has them
   * @param name the name in their addresses
   * @returns { numbers: Map station → number, entries: what is kept now }
   */
  numbered(list, before, name) {
    if (list.length < 2 && !before.length) return null;
    const { stations } = this.timetable;
    const pairs = [];
    for (const i of list) {
      before.forEach(([lat, lon], e) => {
        const away = metres(stations[i].lat, stations[i].lon, lat, lon);
        if (away <= KEPT_NUMBER_M) pairs.push([away, i, e]);
      });
    }
    pairs.sort((a, b) => a[0] - b[0]);
    const numbers = new Map();
    const used = new Set();
    for (const [, i, e] of pairs) {
      if (numbers.has(i) || used.has(e)) continue;
      numbers.set(i, before[e][2]);
      used.add(e);
    }
    let top = Math.max(0, ...before.map((entry) => entry[2]));
    // (numbered for the first time, the one that had the name alone before keeps it, where that is known, else the
    // busiest: as a rule that one)
    const fresh = list.filter((i) => !numbers.has(i));
    const first = before.length ? [] : [this.hadAlone(fresh, name) ?? this.firstOf(fresh)];
    for (const i of [...first, ...this.alongPlaces(fresh.filter((i) => !first.includes(i)))]) numbers.set(i, ++top);
    const entries = [...before.filter((_, e) => !used.has(e)), ...[...numbers].map(([i, number]) => [round5(stations[i].lat), round5(stations[i].lon), number])];
    return { numbers, entries: entries.sort((a, b) => a[2] - b[2]) };
  }

  /** Stations in the order of their places along the line on which they lie apart: from the south, or from the west. */
  alongPlaces(list) {
    const { stations } = this.timetable;
    if (list.length < 2) return list;
    const spread = (values) => Math.max(...values) - Math.min(...values);
    const northSouth = spread(list.map((i) => stations[i].lat));
    const eastWest = spread(list.map((i) => stations[i].lon)) * Math.cos((stations[list[0]].lat * Math.PI) / 180);
    const [first, second] = northSouth >= eastWest ? ['lat', 'lon'] : ['lon', 'lat'];
    return [...list].sort((a, b) => stations[a][first] - stations[b][first] || stations[a][second] - stations[b][second] || a - b);
  }

  /**
   * The stations in the order of their own names (named, as addresses had
   * them before #288), and in that of their cells (placed, with the cells of
   * them in that order): lists of numbers, 4 MB for all of Germany. Made when
   * an address is first looked for that is no stop's own address now, in
   * half a second.
   */
  indexNames() {
    if (this.named) return;
    const { stations } = this.timetable;
    this.named = orderOf(stations.map((station) => slug(station.name)));
    const cells = stations.map((station) => cellOf(station.lat, station.lon));
    this.placed = Int32Array.from(cells.keys()).sort((a, b) => cells[a] - cells[b] || a - b);
    this.cells = Float64Array.from(this.placed, (i) => cells[i]);
  }

  /**
   * The station that an address names, as its number in timetable.stations,
   * or -1: the one whose address it is, or was before #288 (its name and its
   * place to four decimals, stopPathAt). Else of those whose addresses have
   * its name, without a place in it the one of the lowest number (the name
   * alone where it has one), with a place the nearest up to SAME_NAME_M away;
   * else the same of those of that name, as addresses had it before, the
   * busiest where it has no place. Else the nearest of any name up to
   * RENAMED_M away from its place. (Of two of a name either side of where
   * the places of their addresses round apart, the place in the one's may be
   * nearer the other.)
   * @param asked a stop as parseAddress (public/address.js) has it
   * @param path the address as asked for, to know it where it is a stop's own
   */
  station({ name, lat, lon }, path = null) {
    this.indexStations();
    const { stations } = this.timetable;
    const placed = lat !== undefined;
    const nearestOf = (numbers, within) => numbers.reduce(([found, best], i) => {
      const away = metres(lat, lon, stations[i].lat, stations[i].lon);
      return away <= best ? [i, away] : [found, best];
    }, [-1, within])[0];
    const keyed = this.withName(name);
    const own = keyed.find((i) => this.stationPath(i) === path);
    if (own !== undefined) return own;
    if (keyed.length && !placed) return keyed.reduce((lowest, i) => ((this.numbers[i] || 1) < (this.numbers[lowest] || 1) ? i : lowest));
    this.indexNames();
    const named = allAt(this.named, (i) => slug(stations[i].name), name);
    const was = named.find((i) => stopPathAt(stations[i].name, stations[i].lat, stations[i].lon) === path);
    if (was !== undefined) return was;
    if (keyed.length) {
      const found = nearestOf(keyed, SAME_NAME_M);
      if (found >= 0) return found;
    }
    if (named.length) {
      const found = placed ? nearestOf(named, SAME_NAME_M) : this.firstOf(named);
      if (found >= 0) return found;
    }
    if (!placed) return -1;
    let found = -1;
    let nearest = RENAMED_M;
    const [row, column] = [Math.floor(lat / CELL), Math.floor(lon / CELL)];
    for (let dLat = -1; dLat <= 1; dLat++) {
      for (let dLon = -1; dLon <= 1; dLon++) {
        const cell = cellAt(row + dLat, column + dLon);
        for (let k = firstAt(this.cells, (key) => key, cell); this.cells[k] === cell; k++) {
          const i = this.placed[k];
          const away = metres(lat, lon, stations[i].lat, stations[i].lon);
          if (away <= nearest) [found, nearest] = [i, away];
        }
      }
    }
    return found;
  }

  /**
   * The lines that an address names by its operator, kind and name, the
   * busiest first, or undefined: those whose address it is; else, where a
   * newer timetable names them otherwise, those it was written of, whose
   * address the page is then sent on to.
   * - A line whose kind has changed, as a feed gives some lines another route
   *   type from one version to the next (#302): of that operator and name,
   *   those of the one other kind of its family (FAMILIES), on rails as the
   *   one asked for, or a bus as that.
   * - A bus the timetable gives as a tram or a U-Bahn (#358), by the address
   *   of that kind.
   * - A line whose operator's name has gained or lost words before it, as a
   *   feed writes a code before it or leaves one out (#305): of that kind and
   *   name, those of the operators whose name in an address ends with the one
   *   asked for, or that it ends with ("800528-db-regio-ag-mitte-region-hessen"
   *   for "db-regio-ag-mitte-region-hessen" and the other way round).
   * @param asked a line as parseAddress (public/address.js) has it
   */
  linesNamed({ agency, mode, name }) {
    const own = this.lines.get(`line/${agency}/${mode}/${name}`);
    if (own) return own;
    const listed = this.listedLines.get(`line/${agency}/${mode}/${name}`);
    if (listed) return listed;
    const family = FAMILIES.find((kinds) => kinds.includes(mode)) ?? [];
    const others = family.filter((kind) => kind !== mode && this.lines.has(`line/${agency}/${kind}/${name}`));
    if (others.length === 1) return this.lines.get(`line/${agency}/${others[0]}/${name}`);
    const alike = (other) => other.endsWith(`-${agency}`) || agency.endsWith(`-${other}`);
    const lines = this.timetable.lines;
    const numbers = this.operatorsOf(mode, name).filter(alike).flatMap((other) => this.lines.get(`line/${other}/${mode}/${name}`));
    return numbers.length ? numbers.sort((a, b) => lines[b].trips - lines[a].trips || a - b) : undefined;
  }

  /** The operators of the lines of a kind and name, as their addresses write them. */
  operatorsOf(mode, name) {
    if (!this.operators) {
      this.operators = new Map(); // "<kind>/<name>" → operators
      for (const key of this.lines.keys()) {
        const [, agency, kind, line] = key.split('/');
        this.operators.set(`${kind}/${line}`, [...(this.operators.get(`${kind}/${line}`) ?? []), agency]);
      }
    }
    return this.operators.get(`${mode}/${name}`) ?? [];
  }

  /**
   * The line that an address names, as its number in timetable.lines, or -1:
   * of those of its name in places apart, the one whose address it is, else
   * the one nearest its place; without a place in it, the busiest. Where a
   * newer timetable names it otherwise, the one it was written of (linesNamed).
   * @param asked a line as parseAddress (public/address.js) has it
   */
  line({ agency, mode, name, lat, lon }) {
    const numbers = this.linesNamed({ agency, mode, name });
    if (!numbers) return -1;
    if (lat === undefined || numbers.length === 1) return numbers[0];
    const own = numbers.find((i) => {
      const place = this.places.get(i);
      if (!place) return false;
      const digits = place.split(',')[0].split('.')[1].length;
      return place === `${lat.toFixed(digits)},${lon.toFixed(digits)}`;
    });
    const away = (i) => metres(lat, lon, ...this.timetable.lines[i].place);
    return own ?? numbers.reduce((best, i) => (away(i) < away(best) ? i : best));
  }

  /**
   * The trips of each line, by its number (lineTrips from lineTripStart[i]
   * to lineTripStart[i + 1]). Made when a trip is first looked for: 7 MB in
   * all of Germany.
   */
  indexTrips() {
    if (this.lineTrips) return;
    const { tripLine, tripCount, lines } = this.timetable;
    const start = new Int32Array(lines.length + 1);
    for (let k = 0; k < tripCount; k++) start[tripLine[k] + 1]++;
    for (let i = 0; i < lines.length; i++) start[i + 1] += start[i];
    const next = start.slice();
    const trips = new Int32Array(tripCount);
    for (let k = 0; k < tripCount; k++) trips[next[tripLine[k]]++] = k;
    [this.lineTripStart, this.lineTrips] = [start, trips];
  }

  /**
   * The run of a trip that an address names, { trip, date } with its service
   * day (yyyymmdd), or null: of the trips of its line that leave their first
   * stop at its day and time, the one from the stop of its name; else, where
   * only one leaves then, that one (its first stop has another name now).
   * @param asked a trip as parseAddress (public/address.js) has it
   */
  trip({ agency, mode, name, day, time, from }) {
    const numbers = this.linesNamed({ agency, mode, name });
    if (!numbers) return null;
    this.indexTrips();
    const tt = this.timetable;
    const calendar = day.replaceAll('-', '');
    // (about when it leaves, to look at the clock of those only: an hour either way, for the change of the clocks)
    const about = serviceDayStart(calendar) + Number(time.slice(0, 2)) * 3600 + Number(time.slice(2)) * 60;
    const found = [];
    // (a trip after midnight may be one of the service day before)
    for (const date of [calendar, addDays(calendar, -1)]) {
      const base = serviceDayStart(date);
      for (const line of numbers) {
        for (let k = this.lineTripStart[line]; k < this.lineTripStart[line + 1]; k++) {
          const trip = this.lineTrips[k];
          const leaves = base + tt.schedDep(trip, 0);
          if (Math.abs(leaves - about) > 3600 || localDate(leaves) !== calendar || localClock(leaves) !== time || !tt.runsOn(trip, date)) continue;
          found.push({ trip, date, from: slug(tt.stops.name[tt.stopsOf(trip)[0]]) });
        }
      }
    }
    const run = found.find((one) => one.from === from) ?? (found.length === 1 ? found[0] : null);
    return run && { trip: run.trip, date: run.date };
  }

  /** The address of trip number `trip` on its service day `date` (yyyymmdd). */
  tripPath(trip, date) {
    const tt = this.timetable;
    const route = tt.tripRoute[trip];
    const leaves = serviceDayStart(date) + tt.schedDep(trip, 0);
    const day = localDate(leaves);
    const line = { agency: tt.routes.agency[route], mode: tt.routeModes[route], name: tt.lineName(route) };
    return tripPath(line, this.#dayOf(day), localClock(leaves), tt.stops.name[tt.stopsOf(trip)[0]]);
  }

  /** A day (yyyymmdd) as the address of a trip has it. */
  #dayOf(day) {
    return `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`;
  }

  /** By which number the address of a connection has the station that is stop number s of the timetable. */
  #codeAt(s) {
    this.indexStations();
    const i = this.stationNumber(s);
    return i >= 0 ? this.codes[i] : codeOf(this.stopAddress(s));
  }

  /**
   * The address of a connection (#430, #477).
   * @param ends { from, to }: the stations it is from and to, by their numbers
   *   in the timetable's stops, as connectionOf takes them
   * @param rides [{ t, date, board, alight }]: trips by their numbers, on
   *   their service days, with the calls where one gets on and off
   */
  connectionPath({ from, to }, rides) {
    const tt = this.timetable;
    const at = ({ t }, call) => tt.stationOf[tt.stopsOf(t)[call]];
    // (by the minutes that have gone by since midnight: an hour that comes twice, as the clocks go back, has each of them once)
    const leaves = ({ t, date, board }) => {
      const at = serviceDayStart(date) + tt.schedDep(t, board);
      const day = localDate(at);
      return { day, minute: Math.floor((at - momentOf(day, '0000')) / 60) };
    };
    const short = (s, known) => (s === known ? null : shortOf(this.#codeAt(s)));
    return `c/${writeCode({
      from: this.#codeAt(from),
      to: this.#codeAt(to),
      rides: rides.map((ride, k) => ({
        ...leaves(ride),
        line: lineCode(slug(tt.lineName(tt.tripRoute[ride.t]))),
        on: short(at(ride, ride.board), k ? at(rides[k - 1], rides[k - 1].alight) : from),
        off: short(at(ride, ride.alight), k === rides.length - 1 ? to : null),
      })),
    })}`;
  }

  /**
   * What finds the stops by the numbers that addresses of connections have of
   * them: the stations in the order of the short ones (coded). And the
   * stops beyond the area, which are no stations: lines that leave the area
   * call there, and one may change there; also those of a station on its edge.
   * By their stations, in which patterns they are at which place (beyond:
   * [pattern, place, …], as visitPattern and visitPosition are for those in the
   * area), and the stations among them by their short numbers (beyondCoded).
   * Made when a connection is first looked for by its address.
   */
  indexCodes() {
    if (this.coded) return;
    this.indexStations();
    this.coded = orderOf(Float64Array.from(this.codes, shortOf));
    this.beyond = new Map();
    const { patternStart, patternStops, stationOf, stops } = this.timetable;
    for (let pattern = 0; pattern < patternStart.length - 1; pattern++) {
      for (let k = patternStart[pattern]; k < patternStart[pattern + 1]; k++) {
        if (stops.region[patternStops[k]]) continue;
        const station = stationOf[patternStops[k]];
        const visits = this.beyond.get(station);
        if (visits) visits.push(pattern, k - patternStart[pattern]);
        else this.beyond.set(station, [pattern, k - patternStart[pattern]]);
      }
    }
    this.beyondCoded = new Map();
    for (const station of this.beyond.keys()) {
      if (this.stationNumber(station) >= 0) continue;
      const short = shortOf(this.#codeAt(station));
      this.beyondCoded.set(short, [...(this.beyondCoded.get(short) ?? []), station]);
    }
  }

  /** The stations that have such a short number, by their numbers in timetable.stations. */
  #coded(short) {
    return allAt(this.coded, (i) => shortOf(this.codes[i]), short);
  }

  /** The number that station number i has in the timetable's stops. */
  #stopOf(i) {
    return this.timetable.stopIndex.get(this.timetable.stations[i].id);
  }

  /**
   * What the address of a connection names: its two ends (`from`, `to`) by
   * their numbers in timetable.stations, when it is planned to leave
   * (`leaves`, epoch seconds), and its rides as connectionPath takes them, or
   * null for those where the timetable does not have one of them (any
   * longer); null where it does not have one of the ends.
   * @param asked a connection as parseAddress (public/address.js) has it: by
   *   its code, or with all of it spelled out, as they were written until #477
   */
  connectionNamed(asked) {
    this.indexCodes();
    const spelled = ({ name, number }) => shortOf(codeOf(stopPath(name, number)));
    const said = asked.code === undefined ? { ...asked, rides: asked.rides.map(({ time, line, on, off }) => ({ time, line: lineCode(line), on: spelled(on), off: spelled(off) })) } : readCode(asked.code);
    if (!said) return null;
    // (a code has the day of every ride, all spelled out only that of the first)
    if (asked.code === undefined) said.rides[0].at = momentOf(said.day.replaceAll('-', ''), said.rides[0].time);
    else for (const ride of said.rides) ride.at = momentOf(ride.day, '0000') + ride.minute * 60;
    const [starts, goals] = [said.from, said.to].map((end) => (asked.code === undefined ? [this.station(end)].filter((i) => i >= 0) : this.#coded(shortOf(end)).filter((i) => this.codes[i] === end)));
    if (!starts.length || !goals.length) return null;
    const rides = this.#ridesNamed(said, starts.map((i) => this.#stopOf(i)), goals.map((i) => this.#stopOf(i)));
    // (of the few stops of a whole country that share a number, the one that the rides start from)
    const tt = this.timetable;
    const own = (ends, ride, call) => (ride && ends.find((i) => this.#stopOf(i) === tt.stationOf[tt.stopsOf(ride.t)[call]])) ?? this.firstOf(ends);
    return { from: own(starts, rides?.[0], rides?.[0].board), to: own(goals, rides?.at(-1), rides?.at(-1).alight), leaves: said.rides[0].at, rides };
  }

  /**
   * The rides of a connection, or null where the timetable does not have one
   * of them: of the trips of a line of that name that are planned to leave the
   * one stop then and call at the other after it, the one that gets there
   * first. One gets on where one got off, or first where the connection
   * starts, and off where it ends, unless a ride says otherwise.
   * @param said { rides } as readCode() has them, each with `at`, when it
   *   leaves (epoch seconds), or with its `time` alone (HHMM): then at the
   *   first such time from CAUGHT_LATE_S before the ride to it is planned to
   *   come in
   * @param starts, goals the stations it may start from and end at
   */
  #ridesNamed({ rides }, starts, goals) {
    const tt = this.timetable;
    const withCode = (short) => [...this.#coded(short).map((i) => this.#stopOf(i)), ...(this.beyondCoded.get(short) ?? [])];
    const found = [];
    let here = starts;
    let caught = 0;
    for (const { at, time, line, on, off } of rides) {
      const [from, until, clock] = at === undefined ? [caught, caught + 25 * 3600, time] : [at, at + 60, null];
      const ride = this.#rideNamed({ line, on: on === null ? here : withCode(on), off: new Set(off === null ? goals : withCode(off)) }, from, until, clock);
      if (!ride) return null;
      found.push(ride);
      here = [tt.stationOf[tt.stopsOf(ride.t)[ride.alight]]];
      caught = serviceDayStart(ride.date) + tt.schedArr(ride.t, ride.alight) - CAUGHT_LATE_S;
    }
    return found;
  }

  /** Where trips call at a station, also beyond the area: [the pattern of their stops, its place in that], one after the other. */
  *#visitsAt(station) {
    const { visitStart, visitPattern, visitPosition } = this.timetable;
    for (let visit = visitStart[station]; visit < visitStart[station + 1]; visit++) yield [visitPattern[visit], visitPosition[visit]];
    const beyond = this.beyond.get(station) ?? [];
    for (let k = 0; k < beyond.length; k += 2) yield [beyond[k], beyond[k + 1]];
  }

  /** One of them, which leaves one of the stations `on` from `from` to `until`, at that time of the clock where one is given (HHMM), and then calls at one of `off`. */
  #rideNamed({ line, on, off }, from, until, clock) {
    const tt = this.timetable;
    let best = null;
    for (const station of on) {
      for (const [pattern, board] of this.#visitsAt(station)) {
        const stops = tt.patternStops.subarray(tt.patternStart[pattern], tt.patternStart[pattern + 1]);
        let alight = board + 1;
        while (alight < stops.length && !off.has(tt.stationOf[stops[alight]])) alight++;
        if (alight >= stops.length) continue;
        for (let k = tt.patternFirst[pattern]; k < tt.patternFirst[pattern + 1]; k++) {
          const t = tt.tripsOfPattern[k];
          if (lineCode(slug(tt.lineName(tt.tripRoute[t]))) !== line) continue;
          // (a trip after midnight is one of the service day before)
          const first = addDays(localDate(from), -1);
          for (let after = 0; after <= 2; after++) {
            const date = addDays(first, after);
            const leaves = serviceDayStart(date) + tt.schedDep(t, board);
            if (leaves < from || leaves >= until || (clock && localClock(leaves) !== clock) || !tt.runsOn(t, date)) continue;
            const arrives = serviceDayStart(date) + tt.schedArr(t, alight);
            if (!best || leaves < best.leaves || (leaves === best.leaves && arrives < best.arrives)) best = { leaves, arrives, ride: { t, date, board, alight } };
          }
        }
      }
    }
    return best?.ride ?? null;
  }

  /** The address of station number i: its name, with its town or its number where it needs them. */
  stationPath(i) {
    this.indexStations();
    return stopPath(this.renamed.get(i) ?? this.keyOf(i), this.numbers[i] || 1);
  }

  /** The number in timetable.stations of the station that is stop number s of the timetable (Timetable.stops), or -1 for one beyond the area. */
  stationNumber(s) {
    if (!this.stationOfStop) {
      const { stations, stopIndex, stops } = this.timetable;
      this.stationOfStop = new Int32Array(stops.name.length).fill(-1);
      stations.forEach((station, i) => {
        this.stationOfStop[stopIndex.get(station.id)] = i;
      });
    }
    return this.stationOfStop[s];
  }

  /** The address of the station that is stop number s of the timetable (Timetable.stops), as answers name stops. */
  stopAddress(s) {
    const i = this.stationNumber(s);
    if (i >= 0) return this.stationPath(i);
    // (one beyond the area, as a line that leaves it has: by its name, as the page of a stop would be named)
    const { stops, towns } = this.timetable;
    return stopPath(stopName({ name: stops.name[s], town: towns?.[stops.town[s]]?.name ?? null }));
  }

  /** The address of line number i. */
  linePath(i) {
    return linePath(this.timetable.lines[i], this.places.get(i));
  }

  /**
   * The addresses of the stations and of all lines, for the sitemap: of the
   * stations those that something leaves (#289: in the coming week), else
   * all that trips call at.
   * @param leaving by station number, 1 where something leaves it (Facts.leavingWithin), or null
   */
  paths(leaving = null) {
    const { stations, stationService } = this.timetable;
    const listed = (i) => (leaving ? leaving[i] === 1 : stationService[i] > 0);
    return [...stations.flatMap((_, i) => (listed(i) ? [this.stationPath(i)] : [])), ...[...this.lines.values()].flat().map((i) => this.linePath(i))];
  }

  /** The lines that call at station number i, the busiest first: [{ name, mode, agency, trips }]. */
  linesAt(i) {
    const tt = this.timetable;
    const station = tt.stopIndex.get(tt.stations[i].id);
    const trips = new Map(); // by the number of the line
    for (let visit = tt.visitStart[station]; visit < tt.visitStart[station + 1]; visit++) {
      const pattern = tt.visitPattern[visit];
      for (let k = tt.patternFirst[pattern]; k < tt.patternFirst[pattern + 1]; k++) {
        const line = tt.tripLine[tt.tripsOfPattern[k]];
        trips.set(line, (trips.get(line) ?? 0) + 1);
      }
    }
    return [...trips].sort((a, b) => b[1] - a[1]).map(([line, count]) => ({ ...tt.lines[line], trips: count }));
  }

  /**
   * What the page of station number i says of it: its title and its
   * description, in a language.
   * @param texts the texts of that language (a module of public/locales)
   */
  stationWords(i, language, texts) {
    const stop = this.timetable.stations[i].name;
    // (its town, where its name does not say it, #254: "in Erlangen" in the description)
    const town = townToShow(stop, this.timetable.towns[this.timetable.stationTown[i]]?.name ?? null);
    const said = town ? t('address.stopInTown', { stop, town }, texts) : stop;
    const lines = this.linesAt(i);
    const named = lines.slice(0, NAMED_LINES);
    // the lines in groups of their kind, the kinds in the order in which their busiest line comes
    const groups = new Map();
    for (const { name, mode } of named) groups.set(mode, [...(groups.get(mode) ?? []), name]);
    const parts = [...groups].map(([mode, names]) => labelled(isolatedEach(names.sort(byName), language).join(commaOf(language)), names[0], mode, texts));
    // then the other kinds that call there, as the chips have them in order
    const others = MODES.filter((mode) => mode !== 'other' && !groups.has(mode) && lines.some((line) => line.mode === mode));
    const words = others.length ? t('address.more', { lines: isolatedEach(parts, language).join(commaOf(language)), kinds: listed(others.map((mode) => t(`address.kind.${mode}`, {}, texts)), language) }, texts) : isolatedEach(parts, language).join(commaOf(language));
    return {
      title: stopTitle(stop, texts, town),
      description: lines.length ? t('address.stopDescription', { stop: said, lines: words }, texts) : t('address.stopDescriptionNone', { stop: said }, texts),
      heading: stop,
      sub: t('departures.title', {}, texts),
    };
  }

  /**
   * What the page of the connections between two stations, by their numbers,
   * says of them (#430). Of this very minute, and as many as there are pairs
   * of stops: not for search engines (unlisted).
   * @param when the time they are for (readWhen in public/leave.js), or null for now: a preview of the link says it (#477)
   */
  journeysWords(from, to, when, language, texts) {
    const { stations } = this.timetable;
    const title = t('address.journeysTitle', { from: this.#withTown(from, texts), to: this.#withTown(to, texts) }, texts);
    return { title, description: when ? whenDescribed(when, language, texts) : title, heading: t('journeys.to', { stop: stations[to].name }, texts), sub: t('board.from', { stop: stations[from].name }, texts), unlisted: true };
  }

  /** The name of station number i with its town, where the name does not say it. */
  #withTown(i, texts) {
    const stop = this.timetable.stations[i].name;
    const town = townToShow(stop, this.timetable.towns[this.timetable.stationTown[i]]?.name ?? null);
    return town ? t('address.stopWithTown', { stop, town }, texts) : stop;
  }

  /**
   * What the page of line number i says of it, in a language (see
   * stationWords). Its description says what the timetable says of its
   * working days, as each of them has it (#289): how often it runs in the
   * hours that holds for, else how many trips go each way; between when and
   * when; how many stops it has, in which towns.
   * @param now the moment, in epoch seconds: its working days are those of the coming weeks
   */
  lineWords(i, language, texts, now = Date.now() / 1000) {
    const { name, mode, agency, headsigns } = this.timetable.lines[i];
    const line = labelled(name, name, mode, texts);
    // (where it goes most of the time, both ways)
    const route = [...headsigns].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([headsign]) => headsign).join(' – ');
    return {
      title: firstUp(t('address.lineTitle', { line, route }, texts).replace(/\s+/g, ' '), language),
      description: firstUp(this.lineDescription(i, line, language, texts, now), language),
      heading: line,
      sub: agency,
    };
  }

  /** The description of line number i (lineWords), with its name as it is said (`line`). */
  lineDescription(i, line, language, texts, now) {
    const known = facts(this.timetable);
    const { stops: count, towns } = known.alongOf(i);
    const stops = t('address.stops', { count }, texts);
    const along = !towns.length ? '' : towns.length <= 2 ? t('address.townsIn', { towns: listed(towns, language) }, texts) : t('address.townsFromTo', { from: towns[0], to: towns.at(-1) }, texts);
    const described = known.described(i, now);
    if (!described) return t('address.lineDescription', { line, stops, towns: along }, texts);
    const { without, often, trips, first, last } = described;
    // (the working days it does not run on, where they are few stretches of days: "4. bis 6. November")
    const stretches = stretchesOf(without, localDate(now));
    const days = !without.length ? t('address.workingDays', {}, texts)
      : stretches.length <= 3 ? t('address.workingDaysExcept', { days: listed(stretches.map((dates) => datesText(dates, language, texts)), language) }, texts)
        : t('address.someWorkingDays', {}, texts);
    const clock = (seconds) => `${Math.floor(seconds / 3600) % 24}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}`;
    const span = { first: clock(first), last: clock(last) };
    if (!often) {
      const [few, many] = trips;
      const counted = few === many ? t('address.trips', { count: few }, texts) : t('address.tripsRange', { few, many }, texts);
      // (one time where all of them leave at the same: a school bus once a day)
      const words = { line, days, trips: counted, ...span, stops, towns: along };
      return first === last ? t('address.lineCountedAt', words, texts) : t('address.lineCounted', words, texts);
    }
    const n = often.often.every ?? often.often.atMost;
    const words = often.often.atMost !== undefined ? t('address.atMost', { count: n }, texts)
      : n % 60 !== 0 ? t('address.every', { count: n }, texts) : n === 60 ? t('address.hourly', {}, texts) : t('address.everyHours', { count: n / 60 }, texts);
    const said = t('address.oftenHours', { often: words, from: String(often.from % 24), to: String(often.to % 24 || 24) }, texts);
    return t('address.lineDescribed', { line, days, often: said, ...span, stops, towns: along }, texts);
  }

  /**
   * What the page of a trip says of it, in a language (see stationWords).
   * It lives for its day: not for search engines (unlisted).
   */
  tripWords(trip, date, language, texts) {
    const tt = this.timetable;
    const route = tt.tripRoute[trip];
    const name = tt.lineName(route);
    const line = labelled(name, name, tt.routeModes[route], texts);
    const to = tt.headsign(trip);
    const leaves = (serviceDayStart(date) + tt.schedDep(trip, 0)) * 1000;
    const time = new Intl.DateTimeFormat(plainLocale(language), { timeStyle: 'short', timeZone: timeZone() }).format(leaves);
    const day = new Intl.DateTimeFormat(plainLocale(language), { day: 'numeric', month: 'long', timeZone: timeZone() }).format(leaves);
    const from = tt.stops.name[tt.stopsOf(trip)[0]];
    return {
      title: firstUp(t('address.tripTitle', { line, to }, texts), language),
      description: firstUp(t('address.tripDescription', { line, to, from, time, day }, texts), language),
      heading: line,
      sub: t('line.to', { destination: to }, texts),
      unlisted: true,
    };
  }
}

/**
 * What the page of one connection says of it (#430), in a language: its
 * title, and below it in the preview of its link its lines, how long it takes
 * and how often one changes (#477).
 * @param data { from, to, connection } as api/connection answers
 */
export function connectionWords(data, language, texts) {
  const drawing = drawingOf(language, texts);
  const { departure, arrival } = data.connection;
  return {
    title: connectionTitle(data, drawing),
    description: connectionDescription(data, drawing),
    heading: `${drawing.time(departure)} – ${drawing.time(arrival)}`,
    sub: t('journeys.to', { stop: data.to.name }, texts),
    unlisted: true,
  };
}

/** The time that connections are asked for, in the words of their list, but always with its date: "Abfahrt Mi., 30. Dez. um 18:00" (#477). */
function whenDescribed(when, language, texts) {
  const { dayDate, weekday: weekdayAt, time } = drawingOf(language, texts);
  const [kind, asked] = when.split('=');
  const date = asked.slice(0, 10).replaceAll('-', '');
  if (kind === 'last') {
    const night = t('leave.night', { from: dayDate(momentOf(date, '1200')), to: weekdayAt(momentOf(addDays(date, 1), '1200')) }, texts);
    return firstUp(t('leave.last', { night }, texts), language);
  }
  const at = momentOf(date, asked.slice(11).replace(':', ''));
  return firstUp(t(kind === 'arrive' ? 'leave.arriveDay' : 'leave.dayAt', { day: dayDate(at), time: time(at) }, texts), language);
}

/** What the page's own words of a connection are made with (public/panel.js), as the page has it (drawing in public/app.js). */
function drawingOf(language, texts) {
  const written = (options) => {
    const format = new Intl.DateTimeFormat(plainLocale(language), { ...options, timeZone: timeZone() });
    return (epoch) => format.format(epoch * 1000);
  };
  return {
    t: (key, params) => t(key, params, texts),
    lang: language,
    time: written({ timeStyle: 'short' }),
    weekday: written({ weekday: 'short' }),
    dayDate: written({ weekday: 'short', day: 'numeric', month: 'short' }),
  };
}

/** A name, or a list of names of one kind: with the kind before it where it is a number, as "Tram 5" and "U1". */
const labelled = (words, first, mode, texts) => (/^\d/.test(first) ? `${t(`address.kind.${mode}`, {}, texts)} ${words}` : words);

/** Words in a list as the language writes one: "a, b und c". */
const listed = (words, language) => listedIn(new Intl.ListFormat(language, { type: 'conjunction' }), words, language);

/**
 * Working days (yyyymmdd, in order) in stretches of days one after the
 * other, as a working week has them: Friday and the Monday after are one.
 * @param from the first day they are of
 */
function stretchesOf(dates, from) {
  const stretches = [];
  // (each working day from the first on, to tell which follow each other)
  const working = [];
  for (let day = from; working.length < 400 && day <= (dates.at(-1) ?? from); day = addDays(day, 1)) if (weekday(day) < 5) working.push(day);
  const place = new Map(working.map((day, k) => [day, k]));
  for (const day of dates) {
    const last = stretches.at(-1);
    if (last && place.get(day) === place.get(last.at(-1)) + 1) last.push(day);
    else stretches.push([day]);
  }
  return stretches;
}

/**
 * A stretch of days as a sentence says it: "4. November", "4. bis 6. November",
 * "30. November bis 2. Dezember" (English: "4 to 6 November"). The month once
 * only where the language writes the day before it; where it writes the month
 * first (Hungarian "november 4."), each day with its month.
 */
export function datesText(dates, language, texts) {
  const at = (date) => new Date(Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8), 12));
  // (the day before the month, as both languages write it in a sentence)
  const locale = language === 'en' ? 'en-GB' : language;
  const full = new Intl.DateTimeFormat(plainLocale(locale), { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const [first, last] = [dates[0], dates.at(-1)];
  if (first === last) return full.format(at(first));
  // (the first day alone as the full date writes it, its dot kept: "4." of "4. November", "4" of "4 November")
  const parts = full.formatToParts(at(first));
  const dayAt = parts.findIndex(({ type }) => type === 'day');
  const once = first.slice(0, 6) === last.slice(0, 6) && dayAt < parts.findIndex(({ type }) => type === 'month');
  const day = parts[dayAt].value + (/^\.\s*$/.test(parts[dayAt + 1]?.value ?? '') ? '.' : '');
  return t('address.dates', { from: once ? day : full.format(at(first)), to: full.format(at(last)) }, texts);
}

// (by the rules of the language: Turkish "ilk" is "İlk")
const firstUp = (text, language) => text.charAt(0).toLocaleUpperCase(language) + text.slice(1);

/**
 * The title of a stop of that name, as its page has it (stationWords), in the
 * language of the texts: with its town where the name does not say it (#254).
 * @param town that town (townToShow in public/stops.js), else null
 */
export const stopTitle = (stop, texts, town = null) => t('address.stopTitle', { stop: town ? t('address.stopWithTown', { stop, town }, texts) : stop }, texts);
