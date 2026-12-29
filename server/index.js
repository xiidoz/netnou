import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { journeysPath, parseAddress, stopPath } from '../public/address.js';
import { readChoice } from '../public/choice.js';
import { readDisplay, readStops } from '../public/display.js';
import { reachStep, squareOf } from '../public/footpaths.js';
import { t, textsIn } from '../public/i18n.js';
import { readWhen } from '../public/leave.js';
import { nearby, placesOf } from '../public/nearby.js';
import { CHANGE_DEFAULT, CHANGE_MAX, CHANGE_MIN, startOf } from '../public/panel.js';
import { kilometres } from '../public/search.js';
import { townToShow } from '../public/stops.js';
import { loadConfig, parseBox, parsePlace } from './config.js';
import { Addresses, connectionWords, KeptNumbers, stopTitle } from './lib/addresses.js';
import { alongRides, connectionOf, hasRun, readRides, waysOf, waysOnFoot } from './lib/connection.js';
import { facts } from './lib/facts.js';
import { FeedUpdater } from './lib/feed.js';
import { publicPath } from './lib/files.js';
import { FOOTPATHS_FILE, Footpaths } from './lib/footpaths.js';
import { answerOf, JourneyThread, stationFor } from './lib/journeys-thread.js';
import { changesOf, PACE, paceOf, reachOf, WALK, walkOf, walksTo } from './lib/journeys.js';
import { OwnWalks } from './lib/own-walk.js';
import { RealtimePoller } from './lib/realtime.js';
import { addressTitle, inlineHashes, LANGUAGE_CODES, languageFor, ownFiles, PAGE_INLINE, pageVersion, panelHtml, pictureSize, renderManifest, renderPage, robotsTxt, securityPolicy, serviceWorker, shellOf, sitemapFiles, titleOf, versionsOfFiles } from './lib/page.js';
import { addDays, localDate, setTimeZone, timeZone } from './lib/time.js';
import { sharesFor, thinOut, ZOOM_ALL, ZOOM_MIN } from './lib/thinning.js';
import { LITE_AHEAD_S, MODES, NEARBY_M, RIDES, lite } from './lib/timetable.js';
import { describeBuild, githubReleases, UpdateChecker } from './lib/update.js';
import { reportedAs, Visits } from './lib/visits.js';
import { WalkWays } from './lib/walks.js';

const log = (message) => console.log(`${new Date().toISOString()} ${message}`);

let config;
try {
  config = loadConfig();
} catch (err) {
  // A wrong setting is for the operator to fix: name it, without a stack trace.
  console.error(`Configuration error: ${err.message}`);
  process.exit(1);
}
setTimeZone(config.timeZone);
const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const build = describeBuild(pkg);
const homepage = pkg.homepage.replace(/#.*$/, '');
// Those the server asks for data can tell what is asking and where to read about it.
const userAgent = `Netnou/${build.version} (+${homepage})`;

let timetable = null;
// The ways of the walks between its stops, looked up on the footpaths the import keeps (#449).
let walkWays = null;
// And what a page needs to find the walk from where its visitor is.
let ownWalks = null;

const realtime = new RealtimePoller({
  url: config.realtimeUrl,
  intervalMs: config.realtimeIntervalMs,
  idleMs: config.realtimeIdleMs,
  getTimetable: () => timetable,
  log,
  userAgent,
});

// The search for connections (#429), in a thread of its own.
const journeys = new JourneyThread({ getTimetable: () => timetable });

const updates = new UpdateChecker({
  current: build.version,
  releases: config.updateCheck ? githubReleases(pkg.repository) : null,
  userAgent,
  log,
});

// Visits of the page, reported to the analytics service the operator names, if any (#114).
const visits = config.visits ? new Visits(config.visits, { publicUrl: config.publicUrl, userAgent, log }) : null;

const feed = new FeedUpdater({
  url: config.feedUrl,
  dataDir: config.dataDir,
  area: config.area,
  agencies: config.agencies,
  checkMs: config.feedCheckMs,
  downloadTimeoutMs: config.downloadTimeoutMs,
  osm: { urls: config.osmUrls, maxAgeMs: config.osmMaxAgeMs },
  log,
  onTimetable(next) {
    timetable = next;
    const footpaths = new Footpaths(path.join(config.dataDir, FOOTPATHS_FILE));
    walkWays = new WalkWays(footpaths, next.stops);
    ownWalks = new OwnWalks(footpaths, next);
    // Trip ids are only valid within one feed version.
    realtime.reset();
    journeys.reset();
    vehicleCache = null;
    searchCache = null;
    describeArea();
  },
});

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.xml': 'application/xml; charset=utf-8',
};
const COMPRESSIBLE = /^(text\/|application\/(json|manifest\+json|xml)|image\/svg)/;

// Data is no page for the results of a search engine, and on an instance that
// is not to be found (NETNOU_SEARCH_ENGINES) nothing is. It may be read all the same:
// a search engine that runs the page asks for data as a browser does, and one
// that may not read an answer never sees that it is asked not to list it.
const NOT_LISTED = { 'X-Robots-Tag': 'noindex' };
// A sitemap lists full addresses, and it is an invitation.
const sitemapAt = config.searchEngines ? config.publicUrl : null;

const SECURITY_HEADERS = {
  ...(config.searchEngines ? {} : NOT_LISTED),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': securityPolicy(config),
};

const gzip = (body) => zlib.gzipSync(body, { level: 6 });
// Brotli at its best: a sixth smaller than gzip for the scripts of the page,
// but most of a second of work for each half of the map library. So it is
// for what is kept once it is compressed, and it is made beside the requests.
const brotli = (body, done) => zlib.brotliCompress(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length } }, done);

/**
 * Whether a browser takes a content coding, by its Accept-Encoding ("gzip,
 * deflate, br"): named with a weight above 0, or not named where "*" is
 * (RFC 9110, 12.5.3). A weight of 0 says that it is not to be used.
 */
function takes(accepted, coding) {
  let weight = null;
  let others = 0;
  for (const part of accepted.split(',')) {
    const match = /^\s*([\w*-]+)\s*(?:;\s*q\s*=\s*([01](?:\.\d{0,3})?))?\s*$/i.exec(part);
    if (!match) continue;
    // (x-gzip is an old name of gzip)
    const name = match[1].toLowerCase().replace(/^x-gzip$/, 'gzip');
    if (name === coding) weight = Number(match[2] ?? 1);
    else if (name === '*') others = Number(match[2] ?? 1);
  }
  return (weight ?? others) > 0;
}

/**
 * A body that is sent again and again, with its compressed forms, each made
 * once: gzip when it is first asked for, Brotli from then on beside the
 * requests. Until that is there, a browser that takes Brotli gets gzip.
 * @param seldom whether many such bodies are sent no more than once: Brotli,
 *   which takes a second of work for a large one, is made for the second
 */
function keep(body, { seldom = false } = {}) {
  let gzipped = null;
  let smallest = null; // with Brotli; false while it is being made, and for good if that fails
  return {
    body,
    /** The smallest form a browser takes that accepts these encodings: [encoding, body]. */
    pick(accepted) {
      if (takes(accepted, 'br')) {
        if (smallest) return ['br', smallest];
        if (seldom) seldom = false;
        else if (smallest === null) {
          smallest = false;
          brotli(body, (err, packed) => {
            if (!err) smallest = packed;
          });
        }
      }
      if (takes(accepted, 'gzip')) return ['gzip', (gzipped ??= gzip(body))];
      return [null, body];
    },
  };
}

/** What an answer that may be compressed depends on: the encodings the browser takes, besides what its headers name already. */
const varies = (headers) => (headers.Vary ? `${headers.Vary}, Accept-Encoding` : 'Accept-Encoding');

/** @param kept the body as keep() has it, for a caller that sends the same again; else it is compressed for this answer alone, with gzip */
function send(req, res, status, type, body, headers = {}, kept = null) {
  const head = { ...SECURITY_HEADERS, 'Content-Type': type, ...headers };
  if (COMPRESSIBLE.test(type)) {
    head.Vary = varies(headers);
    if (body.length > 1024) {
      const accepted = req.headers['accept-encoding'] ?? '';
      let encoding = null;
      if (kept) [encoding, body] = kept.pick(accepted);
      else if (takes(accepted, 'gzip')) [encoding, body] = ['gzip', gzip(body)];
      if (encoding) head['Content-Encoding'] = encoding;
    }
  }
  head['Content-Length'] = body.length;
  res.writeHead(status, head);
  res.end(req.method === 'HEAD' ? undefined : body);
}

function sendJson(req, res, status, value, headers = {}) {
  send(req, res, status, MIME['.json'], Buffer.from(JSON.stringify(value)), { 'Cache-Control': 'no-store', ...NOT_LISTED, ...headers });
}

/** Whether If-None-Match names `etag`: a list of tags, any of them possibly weak (W/"…"), or "*". */
function etagMatches(req, etag) {
  const tags = (req.headers['if-none-match'] ?? '').split(',').map((tag) => tag.trim().replace(/^W\//, ''));
  return tags.includes(etag) || tags.includes('*');
}

// Each static file with its compressed forms, by path: the map library is
// over a megabyte, too much to compress again for every visitor.
const compressed = new Map();

// The operator's own icons and picture for previews of links, if they have
// put any into a folder for them (NETNOU_BRAND_DIR): looked for once, at the start.
const own = ownFiles(config.brandDir);
const previewSize = own.preview ? pictureSize(own.files.get(own.preview)) : null;
if (own.files.size) log(`Own files from ${config.brandDir}: ${[...own.files.keys()].join(', ')}`);
// (and the version of each, by which the page names them: a changed icon has a new address)
const fileVersions = versionsOfFiles(own, config.publicDir);

// The page is index.html with what the instance is written into it
// (lib/page.js), in the language the address asks for, else in the one the
// browser asks for, else in the main language of the instance. Put together
// once for each and again when the file has changed.
const texts = Object.fromEntries(await Promise.all(LANGUAGE_CODES.map(async (code) => [code, textsIn(code, (await import(`../public/locales/${code}.js`)).default)])));
const pages = new Map();

// The style sheets and the first script of the page come within it
// (PAGE_INLINE in lib/page.js), and the Content-Security-Policy of the page
// allows them by their hashes: read again when one of them has changed.
let inlined = null;
function pageInline() {
  const files = PAGE_INLINE.map((file) => path.join(config.publicDir, file));
  const stamp = files.map((file) => {
    const stat = fs.statSync(file);
    return `${stat.size}-${stat.mtimeMs}`;
  }).join();
  if (inlined?.stamp !== stamp) {
    const inline = new Map(PAGE_INLINE.map((file, i) => [file, fs.readFileSync(files[i], 'utf8')]));
    inlined = { stamp, inline, headers: { 'Content-Security-Policy': securityPolicy(config, inlineHashes(inline)) } };
  }
  return inlined;
}

/** The language a page is sent in: the one its address asks for (`asked`), else the browser's, else the main one of the instance. */
function pageLanguage(req, url) {
  const asked = LANGUAGE_CODES.includes(url.searchParams.get('lang')) ? url.searchParams.get('lang') : null;
  // (the header is read for this one answer and kept nowhere)
  return { asked, language: asked ?? languageFor(req.headers['accept-language'], config.language) };
}

/** index.html as it is sent (renderPage), in a language: the page itself, or at the address of a stop or a line. */
function pageBody(language, asked, address = null) {
  const file = path.join(config.publicDir, 'index.html');
  return Buffer.from(renderPage(fs.readFileSync(file, 'utf8'), { language, main: config.language, asked, texts: texts[language], siteName: config.siteName, areaName: config.areaName, siteTitle: config.siteTitle[language], siteDescription: config.siteDescription[language], links: config.links, preview: own.preview, previewSize, publicUrl: config.publicUrl, listed: config.searchEngines, searchLanguages: config.searchLanguages, styleUrl: config.styleUrl, mapOrigins: config.mapOrigins, kinds: timetable?.kinds ?? null, rides: timetable?.rides ?? null, nearby: nearbySent(), address, inline: pageInline().inline, fileVersions, version: shell().version }));
}

const etagOf = (body) => `"${crypto.createHash('sha1').update(body).digest('hex').slice(0, 16)}"`;

function servePage(req, res, url) {
  const file = path.join(config.publicDir, 'index.html');
  const stat = fs.statSync(file);
  // (the page has a chip for each kind of transport the timetable has, and the stations its search suggests: another timetable may need another page)
  const stamp = `${stat.size}-${stat.mtimeMs}-${pageInline().stamp}-${shell().version}-${timetable?.kinds.join() ?? ''}-${timetable?.rides.join() ?? ''}-${nearbySent().map((stop) => stop.path).join()}`;
  const { asked, language } = pageLanguage(req, url);
  // (the page of an address with a language names that address as its own: not the same page)
  const key = asked ? `?lang=${asked}` : language;
  let page = pages.get(key);
  if (page?.stamp !== stamp) {
    const body = pageBody(language, asked);
    page = { stamp, body, etag: etagOf(body), packed: null };
    pages.set(key, page);
  }
  // Always revalidate, as the files are: a deploy shows up immediately. Where
  // the address names no language, the same address has an answer for each:
  // whoever keeps answers is told to keep them apart by the browser's languages.
  const headers = { ETag: page.etag, 'Cache-Control': 'no-cache', ...(asked ? {} : { Vary: 'Accept-Language' }), ...pageInline().headers };
  // (a visit whether the page is sent or "not modified")
  visits?.seen(req, res, { pathname: url.pathname, query: url.searchParams, title: (page.title ??= titleOf(page.body.toString())) });
  if (etagMatches(req, page.etag)) {
    res.writeHead(304, { ...headers, Vary: varies(headers) });
    return res.end();
  }
  return send(req, res, 200, MIME['.html'], page.body, headers, (page.packed ??= keep(page.body)));
}

// What the addresses of stops, lines (#37) and trips (#178) name, in the
// timetable of the moment: looked up again in each new one, with the numbers
// of stops of one name in a town kept from the one before, and that one's
// addresses while they are there (#288).
let addresses = null;
const keptNumbers = new KeptNumbers(path.join(config.dataDir, 'stop-numbers.json'));
const addressesNow = () => (addresses?.timetable === timetable ? addresses : (addresses = new Addresses(timetable, keptNumbers, addresses)));
/** The address of the station that is stop number s of the timetable, as answers name it. */
const stopAddress = (s) => addressesNow().stopAddress(s);

/**
 * What an address of a stop, a line or a trip names in the timetable
 * (lib/addresses.js), or null: { type, found, path }, with the number of the
 * station or line, or the run of the trip ({ trip, date }), and its address
 * now; of the connections between two stops (#430) { from, to }, what each of
 * their addresses names. To the stop they start from, it is that stop's. Of
 * one connection also its rides, as connectionOf takes them, and the address
 * of the list it is of (`list`). Where it has run, and the live data of its
 * trips is gone with which alone it was the connection it was, or where the
 * timetable does not have it, its address names the list, with when it was to
 * leave (`ran`) where that is past.
 */
function addressed(asked) {
  const path = asked.toLowerCase();
  const named = parseAddress(path);
  if (!named || !timetable) return null;
  if (named.type === 'journeys') {
    const [from, to] = [named.from, named.to].map(({ name, number }) => addressed(stopPath(name, number)));
    if (!from || !to) return null;
    if (from.found === to.found) return from;
    const list = journeysPath(from.path, to.path);
    return { type: 'journeys', found: { from, to }, list, path: list };
  }
  if (named.type === 'connection') {
    const one = addressesNow().connectionNamed(named);
    if (!one) return null;
    const [from, to] = [one.from, one.to].map((found) => ({ type: 'stop', found, path: addressesNow().stationPath(found) }));
    if (from.found === to.found) return from;
    const list = journeysPath(from.path, to.path);
    const ends = { from: stopOf(from), to: stopOf(to) };
    const { rides } = one;
    const now = Date.now() / 1000;
    const connection = rides && connectionOf(timetable, realtime.snapshot, rides, { ...ends, pace: PACE });
    if (connection && (!hasRun(connection, now) || rides.every(({ t, date }) => hasLive(t, date)))) return { type: 'connection', found: { from, to, rides, connection }, list, path: addressesNow().connectionPath(ends, rides) };
    return { type: 'journeys', found: { from, to }, list, path, ...(one.leaves < now ? { ran: one.leaves } : {}) };
  }
  if (named.type === 'trip') {
    const run = addressesNow().trip(named);
    return run && { type: 'trip', found: run, path: addressesNow().tripPath(run.trip, run.date) };
  }
  const found = named.type === 'stop' ? addressesNow().station(named, path) : addressesNow().line(named);
  if (found < 0) return null;
  return { type: named.type, found, path: named.type === 'stop' ? addressesNow().stationPath(found) : addressesNow().linePath(found) };
}

/** The number a stop has in the timetable's stops that an address names (addressed). */
const stopOf = (named) => timetable.stopIndex.get(timetable.stations[named.found].id);

/** Whether the realtime feed says anything of a trip on its service day, as it does until some time after it has run. */
const hasLive = (t, date) => {
  const day = realtime.snapshot?.day(date) ?? -1;
  return day >= 0 && realtime.snapshot.row(day, t) >= 0;
};

/**
 * What an address names (addressed), as api/address answers it, and the page
 * of the address has it (#333): what the page opens it by.
 */
function addressAnswer({ type, found, path, list, ran }) {
  if (type === 'trip') return { type, id: `${timetable.tripId(found.trip)}_${found.date}`, path };
  if (type === 'journeys' || type === 'connection') {
    const place = (stop) => {
      const { name, lat, lon } = timetable.stations[stop.found];
      return { name, lat, lon, path: stop.path };
    };
    const ends = { from: place(found.from), to: place(found.to) };
    if (type === 'connection') return { type, rides: found.rides.map(({ t, date, board, alight }) => `${timetable.tripId(t)}_${date}.${board}.${alight}`).join(','), ...ends, list, path };
    // (of a connection that has run: the list is at an address of its own)
    return { type, ...ends, path: list, ...(ran ? { ran } : {}) };
  }
  if (type === 'stop') {
    const { name, lat, lon } = timetable.stations[found];
    return { type, name, lat, lon, path };
  }
  const { name, mode, agency, place } = timetable.lines[found];
  return { type, name, mode, agency, at: place, path };
}

/**
 * What api/departures answers for a station (and the page of its address has
 * in it, #333), null for one the timetable does not have: its departures,
 * of the lines chosen where some are (public/choice.js, #164); what leaves it
 * today (#289); its address, which the page writes into its own (#288).
 * @param directions with what there is to choose from: asked for once, as it
 *   does not change with the minute
 * @param lines with every line of it and its next departure each way, while
 *   the page shows them: of all, whatever is chosen (#255)
 * @param later with the departures after those, and after the next one of
 *   each way, of the next LATER_S seconds: the page asks for them now and
 *   then, and keeps them for while its connection is lost (#364)
 * @param arrival where the stop is opened from a trip, the trip's arrival
 *   there (#428), { tripId, date, call, change, since } as askedArrival()
 *   reads it: the departures from then plus the minutes to change, and the
 *   arrival itself; once it is past, or the stop skipped or the trip
 *   cancelled, the departures from now. Null where the trip does not call
 *   at this stop by that call.
 * @param near with the departures of the stops close by too (#428), each
 *   with the name of its stop, as for the whole visit from a trip
 * @param pace the rider's walking pace in km/h, for the walks to those (#430)
 * @param walk the longest walk there they set, in minutes (#449)
 */
function departuresAnswer(stationId, now, { chosen = [], directions = false, lines = false, later = false, arrival: asked = null, near: nearAsked = false, pace = PACE, walk = WALK } = {}) {
  const station = timetable.stopIndex.get(stationId);
  const arrival = asked && station !== undefined ? arrivalOf(asked, station, now) : null;
  const walks = walksTo((arrival || nearAsked) && station !== undefined ? timetable.nearbyStations(station, Math.min(NEARBY_M, reachOf(walk, pace))) : [], pace);
  const near = [...walks.keys()];
  const around = { from: arrival?.start ?? null, near, walks, leaveOut: arrival ? { t: arrival.t, date: asked.date } : null };
  // (where the trip has got later since the list was opened, what it may now miss comes on top of the limit; the
  // lines of the stop have each way's next departure from the start afresh, as missed ones stay only in the list)
  const board = timetable.departures(stationId, now, realtime.snapshot, { lines: chosen, windowS: LATER_S, later, ...around, counted: arrival?.fresh ?? null });
  if (!board) return null;
  const known = near.length ? facts(timetable).stops([timetable.stopIndex.get(board.id), ...near], now) : stopFacts(board.id, now);
  return {
    now,
    realtimeAt: realtimeAt(),
    ...board,
    today: { ...todayOf(known), ...(near.length ? { nearby: true } : {}) },
    path: stopAddress(timetable.stopIndex.get(board.id)),
    ...(arrival ? { arrival: { line: arrival.line, mode: arrival.mode, to: arrival.to, planned: arrival.planned, delay: arrival.delay, platform: arrival.platform, start: arrival.start, state: arrival.state } } : {}),
    ...(directions ? { directions: timetable.directions(board.id, { near }) } : {}),
    ...(lines ? linesOf(board.id, now, known, later, { ...around, from: arrival?.fresh ?? null }) : {}),
  };
}

/**
 * A trip's arrival at a station (#428), as api/departures answers with it:
 * `state` ahead, arrived (it is past), skipped or cancelled; while it is
 * ahead, `start` where its list starts: the minute of the arrival plus the
 * minutes to change, as the page counts them (startOf in public/panel.js),
 * or the start the list has already where that is earlier, as a list from
 * an arrival only ever starts earlier; `fresh` where it would start without
 * the one it has. Null where the trip does not get to this station by that
 * call.
 */
function arrivalOf({ tripId, date, call, change, since }, station, now) {
  const found = timetable.arrivalAt(tripId, date, call, realtime.snapshot);
  if (!found || found.station !== station) return null;
  const expected = found.planned + (found.delay ?? 0);
  const state = found.cancelled ? 'cancelled' : found.skipped ? 'skipped' : expected < now ? 'arrived' : 'ahead';
  const fresh = state === 'ahead' ? startOf(found, change) : null;
  return { ...found, state, start: fresh === null ? null : Math.min(since ?? Infinity, fresh), fresh };
}

// The minutes to change at a stop (#428): whole minutes as the page lets them be set, and what it has unless they are set where they are not given as such.
const changeOf = (text) => {
  // (none and an empty one are no number either, which Number() reads as 0)
  const minutes = text === null || text.trim() === '' ? NaN : Math.round(Number(text));
  return Number.isFinite(minutes) ? Math.min(CHANGE_MAX, Math.max(CHANGE_MIN, minutes)) : CHANGE_DEFAULT;
};

/** What a rider has set for the search, as it takes that: seconds to change, km/h, minutes for the longest walk, and the kinds of transport left out (#457), of those there are and in one order. */
const setIn = (params) => {
  const without = (params.get('without') ?? '').split(',');
  return { change: changeOf(params.get('change')) * 60, pace: paceOf(params.get('pace')), longest: walkOf(params.get('walk')), without: RIDES.filter((kind) => without.includes(kind)) };
};

/** The trip's arrival api/departures is asked for (?trip=<id>_<yyyymmdd>&call=&change=&since=), or null. */
function askedArrival(params) {
  const trip = /^(.+)_(\d{8})$/.exec(params.get('trip') ?? '');
  if (!trip) return null;
  return { tripId: trip[1], date: trip[2], call: Number(params.get('call')), change: changeOf(params.get('change')), since: Number(params.get('since')) || null };
}

// How far ahead a stop's answer looks (Timetable.departures), and the departures the page keeps for while its
// connection is lost go (#364).
const LATER_S = 7200;

/**
 * What the timetable says of a station beyond the minute (#289), of the
 * service day of a moment: its first and last departure, its lines, each
 * line's facts there, the towns they go to (lib/facts.js).
 */
const stopFacts = (stationId, now) => facts(timetable).stop(timetable.stopIndex.get(stationId), now);

/**
 * Of the facts of a station (stopFacts), what the line below its name says;
 * and the names it has that day in more than one kind, such as tram 4 and a
 * bus 4 that stands in for it, whose badges then say their kind. With the
 * date of that service day: what the page holds of it says nothing of
 * another (#375).
 */
const todayOf = (known) => ({ date: known.date, first: known.first, last: known.last, ...(known.allDay ? { allDay: true } : {}), lines: known.lines.size, all: known.all, twoKinds: twoKinds(known.lines.keys()) });

/**
 * What api/journeys answers (#430): the connections found and those beside
 * them (`also`, #449), each with its address, the two stops as the page names and draws them and the address of
 * their list; the way of the walk all the way as its `path`; and of each ride whether its stop has the name of its line in
 * two kinds that day, whose badge then says the kind (todayOf).
 */
function journeysAnswer(answer, from, to, now) {
  const ends = endsOf(from, to);
  const { list, ...given } = connectionsAnswer(answer, ends, now);
  const path = given.walk && walkWays.way(timetable.platformsOf(from), timetable.platformsOf(to), given.walk.metres);
  if (path) given.walk.path = path;
  return { ...given, realtimeAt: answer.realtimeAt, ...ends, path: list };
}

/**
 * What api/connection answers (#430): one connection as it is now, as
 * api/journeys has it, the way of each of its walks as `path`, the two stops
 * it is between, and each ride's stops and way (Timetable.ride), with how its vehicle gets to where one gets on, until it has
 * left there (`before`, Timetable.wayTo); when the vehicles of the lines it takes are on the way
 * one rides (alongRides); its address, and that of the list it is of; and what missing a change to come leaves (missed() in
 * lib/journeys.js), where the search has that in time. Null where the timetable does not have it.
 * @param rides as readRides() has them
 * @param asked { from, to, change, pace, longest }, as the search takes them: the two stops, and what whoever opens it has set
 */
async function connectionAnswer(rides, asked, now) {
  const { from, to, pace } = asked;
  const ridden = numbered(rides);
  const searched = timetable;
  const connection = connectionOf(timetable, realtime.snapshot, ridden, { from, to, pace });
  if (!connection) return null;
  const changes = changesOf(timetable, connection).filter(({ change }) => change.dep > now);
  if (changes.length) {
    const found = await soon(journeys.ask({ ...asked, changes: changes.map(({ change }) => change) }, realtime.snapshot), MISSED_MS);
    // (without it the page keeps to what its list said; and by the numbers of another timetable nothing can be said)
    if (timetable !== searched) return connectionAnswer(rides, asked, now);
    found?.missed.forEach((stranded, k) => { changes[k].ride.stranded = stranded; });
  }
  const ends = endsOf(from, to);
  const { connections: [given], list } = connectionsAnswer({ timetable, connections: [connection], walk: null, later: null }, ends, now);
  waysOnFoot(timetable, connection.legs, walkWays).forEach((path, k) => path && (given.legs[k].path = path));
  return {
    now,
    realtimeAt: realtimeAt(),
    ...ends,
    list,
    path: given.path,
    connection: given,
    rides: connection.legs.flatMap(({ ride }) => (ride ? [{ ...timetable.ride(ride.t, ride.date, ride.board, ride.alight, realtime.snapshot), before: ride.dep > now ? timetable.wayTo(ride.t, ride.board) : null }] : [])),
    vehicles: alongRides(timetable, ridden, vehicles().all),
  };
}

/** What a promise gives, or null where it fails or takes longer than `ms`. */
const soon = (promise, ms) => new Promise((resolve) => {
  const timer = setTimeout(resolve, ms, null);
  promise.catch(() => null).then((value) => {
    clearTimeout(timer);
    resolve(value);
  });
});

/** Rides as readRides() has them, their trips by their numbers in the timetable. */
const numbered = (rides) => rides.map(({ trip, ...ride }) => ({ ...ride, t: timetable.tripIndex.get(trip) }));

/** The numbers of the lines that trips run on, as vehicles carry them (lineIndex). */
const tripLines = (trips) => new Set(trips.map(({ t }) => timetable.tripLine[t]));

/** The two stops that connections are between, as the page names and draws them, with their addresses. */
function endsOf(from, to) {
  const { stops, towns } = timetable;
  const stop = (s) => ({ id: stops.id.get(s), name: stops.name[s], town: towns[stops.town[s]]?.name ?? null, lat: stops.lat[s], lon: stops.lon[s], modes: timetable.stations[addressesNow().stationNumber(s)]?.modes ?? [], path: stopAddress(s) });
  return { from: stop(from), to: stop(to) };
}

/** Connections as api/journeys answers with them (answerOf), each with its address and that of the stop its first ride leaves from (`start`), and the address of their list. */
function connectionsAnswer(answer, ends, now) {
  const names = new Map(); // station id → the names it has in two kinds
  const twoKindsAt = (id, line) => {
    if (!names.has(id)) names.set(id, todayOf(stopFacts(id, now)).twoKinds);
    return names.get(id).includes(line);
  };
  const list = journeysPath(ends.from.path, ends.to.path);
  const { connections, also, ...given } = answerOf(answer.timetable, answer, now, twoKindsAt);
  const between = { from: timetable.stopIndex.get(ends.from.id), to: timetable.stopIndex.get(ends.to.id) };
  const addressed = (listed, found) => listed.map((connection, i) => {
    const rides = found[i].legs.flatMap(({ ride }) => (ride ? [ride] : []));
    const start = timetable.stationOf[timetable.stopsOf(rides[0].t)[rides[0].board]];
    return { ...connection, path: addressesNow().connectionPath(between, rides), start: stopAddress(start) };
  });
  return { ...given, connections: addressed(connections, answer.connections), also: addressed(also, answer.also ?? []), list };
}

/** The connection an address names (addressed), with its two ends, as api/connection answers. */
function foundConnection({ from, to, connection }) {
  const ends = endsOf(stopOf(from), stopOf(to));
  const { connections: [given] } = connectionsAnswer({ timetable, connections: [connection], walk: null, later: null }, ends, Date.now() / 1000);
  return { ...ends, connection: given };
}

/** Of lines by their index, the names that more than one kind of them has. */
function twoKinds(indexes) {
  const kinds = new Map();
  for (const index of indexes) {
    const { name, mode } = timetable.lines[index];
    if (!kinds.has(name)) kinds.set(name, new Set());
    kinds.get(name).add(mode);
  }
  return [...kinds].filter(([, modes]) => modes.size > 1).map(([name]) => name);
}

/**
 * Every line of a station with its next departure each way (Timetable.linesAt, #255), each with the address of its page
 * and each way with how often it leaves there that way today (#289); and the towns they go to.
 */
function linesOf(stationId, now, known = stopFacts(stationId, now), later = false, around = {}) {
  const lines = timetable.linesAt(stationId, now, realtime.snapshot, { laterS: later ? LATER_S : 0, ...around }).map(({ index, ways, ...line }) => ({
    ...line,
    path: addressesNow().linePath(index),
    ways: ways.map((way) => ({ ...way, facts: known.lines.get(index)?.get(way.to) ?? null })),
  }));
  return { lines, towns: { towns: known.towns, more: known.more } };
}

/**
 * A stop or a line that the page opens, which it marks in its first request
 * for it (?open=1): a visit of its address (#158), with the title its page
 * has in the language the browser asks for.
 * @param path the address, as addressed() has it
 * @param titled (language, texts) => the title of what it names (lib/addresses.js)
 */
function visitOpened(req, res, url, path, titled) {
  if (!visits || url.searchParams.get('open') !== '1') return;
  const language = languageFor(req.headers['accept-language'], config.language);
  visits.opened(req, res, { pathname: `/${path}`, title: addressTitle(titled(language, texts[language]), config.siteName) });
}

/**
 * The page at the address of a stop or a line (#37), with what it names
 * written into it for search engines and previews. An address that names
 * it otherwise than its own does now (the stop has moved a little, or has
 * another name) sends the browser on to that one; one that names nothing is
 * the page saying so, with 404. Without a timetable that cannot be told
 * yet: the page is sent as it is, and asks again when there is one.
 */
function serveAddress(req, res, url) {
  const asked = decodeURIComponent(url.pathname.slice(1));
  // (the page's own files are as many steps up as the address is deep)
  const address = { path: asked, depth: asked.split('/').length - 1 };
  const { asked: askedLanguage, language } = pageLanguage(req, url);
  const words = texts[language];
  let status = 200;
  let visited = reportedAs(asked);
  if (timetable) {
    const named = addressed(asked);
    if (!named) {
      address.gone = t(asked.startsWith('line/') ? 'address.lineGone' : asked.startsWith('trip/') ? 'address.tripGone' : /^c\//i.test(asked) ? 'address.gone' : 'address.stopGone', {}, words);
      status = 404;
    } else if (named.path !== asked) {
      res.writeHead(301, { ...SECURITY_HEADERS, Location: `${'../'.repeat(address.depth)}${named.path}${url.search}`, 'Cache-Control': 'no-cache' });
      return res.end();
    } else {
      const { found } = named;
      Object.assign(address, named.type === 'journeys' ? addressesNow().journeysWords(found.from.found, found.to.found, readWhen(url.search), language, words) : named.type === 'connection' ? connectionWords(foundConnection(found), language, words) : named.type === 'stop' ? addressesNow().stationWords(found, language, words) : named.type === 'line' ? addressesNow().lineWords(found, language, words) : addressesNow().tripWords(found.trip, found.date, language, words));
      // (the departures of a stop and the vehicles of a line as its details show them now, #254; and the answer they are
      // made of, as the page would ask for it, which it takes as its first, #333)
      const at = { language, texts: words, timeZone: timeZone(), now: Math.floor(Date.now() / 1000), fixed: readDisplay(url.search, MODES)?.fixed ?? false };
      let answer = null;
      let further;
      if (named.type === 'stop') {
        const id = timetable.stations[found].id;
        const all = departuresAnswer(id, at.now, { directions: true, lines: true });
        if (all) {
          address.panel = panelHtml('stop', all, at);
          // (of the lines the address asks for, where it asks for some, as the page shows them)
          const chosen = readChoice(url.searchParams.get('lines'));
          answer = chosen.length ? { ...all, departures: timetable.departures(id, at.now, realtime.snapshot, { lines: chosen }).departures } : all;
          // (and the further stops of a board, as the page would ask for each, so that the board comes whole)
          further = readStops(url.search, named.path.slice('stop/'.length)).map(({ path: stop }) => {
            const other = addressed(`stop/${stop}`);
            if (other?.type !== 'stop') return { path: stop, gone: true };
            return { path: stop, found: addressAnswer(other), answer: departuresAnswer(timetable.stations[other.found].id, at.now) };
          });
        }
      } else if (named.type === 'line') {
        const { realtime: feedTime, all } = vehicles();
        const line = { ...timetable.lineVehicles(found, all, stopAddress), facts: facts(timetable).line(found, at.now) };
        address.panel = panelHtml('line', line, at);
        answer = { now: at.now, realtimeAt: feedTime, ...line, path: named.path };
      } else if (named.type === 'journeys' || named.type === 'connection') {
        // (the connections are searched for once the page asks, and one is told at the visitor's pace; the visit is one of the stop they start from, reportedAs)
        visited = found.from.path;
        address.visitedTitle = addressTitle(addressesNow().stationWords(found.from.found, language, words).title, config.siteName);
      } else {
        const trip = timetable.trip(timetable.tripId(found.trip), found.date, realtime.snapshot);
        if (trip) answer = { now: at.now, realtimeAt: realtimeAt(), ...trip, address: named.path };
      }
      // (with the time of the realtime data, as api/vehicles says it: whether the delays are current, which the details show by it)
      if (answer) address.sent = { timeZone: at.timeZone, realtime: realtimeAt(), found: addressAnswer(named), answer, ...(further?.length ? { further } : {}) };
    }
  }
  const body = pageBody(language, askedLanguage, address);
  const etag = etagOf(body);
  // (a trip lives for its day: not for search engines either)
  const headers = { ETag: etag, 'Cache-Control': 'no-cache', ...(askedLanguage ? {} : { Vary: 'Accept-Language' }), ...(status === 200 && !address.unlisted ? {} : NOT_LISTED), ...pageInline().headers };
  // (the page of a stop, a line, or of one no longer in the timetable is a visit as the page is)
  visits?.seen(req, res, { pathname: visited === asked ? url.pathname : `/${visited}`, title: address.visitedTitle ?? titleOf(body.toString()), asked: url.pathname, query: url.searchParams });
  if (status === 200 && etagMatches(req, etag)) {
    res.writeHead(304, { ...headers, Vary: varies(headers) });
    return res.end();
  }
  return send(req, res, status, MIME['.html'], body, headers);
}

// What the paths of stops, lines, trips and connections (c/) begin with.
const OF_ADDRESS = /^\/(stop|line|trip|c)\//i;

/**
 * A path as it is answered (#198): without a slash twice in a row, and the
 * address of a stop, a line, a trip or a connection without one at its end. One in
 * another form is sent on to this one (moved).
 */
function cleanPath(pathname) {
  const clean = pathname.replace(/\/{2,}/g, '/');
  return /^\/(stop|line|trip|c)\/./i.test(clean) ? clean.replace(/\/$/, '') : clean;
}

/**
 * Sends the browser on (301) from the path it asked for to another, given
 * from where the instance is, by an address from where the browser is: an
 * instance may be at a path of its own behind a proxy.
 */
function moved(res, from, to, headers = {}) {
  // (relative, as the public address of the instance may have a path of its own; the top of it is ./)
  res.writeHead(301, { ...SECURITY_HEADERS, Location: `${'../'.repeat(from.split('/').length - 2)}${to.slice(1) || './'}`, 'Cache-Control': 'no-cache', ...headers });
  res.end();
}

/** The query of an address without the language it asks for, the rest as it was written: "?lang=de&board=x" → "?board=x". */
function withoutLanguage(search) {
  const rest = search.slice(1).split('&').filter((part) => part && decodeURIComponent(part.split('=')[0]) !== 'lang');
  return rest.length ? `?${rest.join('&')}` : '';
}

/** Whether a request is a browser's for a page: it takes HTML, which a script, a picture or a style sheet does not. */
const asksForPage = (req) => /\btext\/html\b/.test(req.headers.accept ?? '');

/**
 * The page at an address that names nothing, for a browser that asks for a
 * page there (#198): with 404, and what the page says at it (addressGone in
 * app.js), as at the address of a stop that is not in the timetable. Not a
 * visit of the page: such paths are tried by scanners above all.
 */
function serveMissing(req, res, url) {
  const { asked: askedLanguage, language } = pageLanguage(req, url);
  // (the page's own files are as many steps up as the browser sees the path deep: "%2F" is no step)
  const address = { path: url.pathname.slice(1), depth: url.pathname.split('/').length - 2, gone: t('address.gone', {}, texts[language]) };
  // (a script that asks for the same address gets JSON: whoever keeps answers is told to keep them apart)
  const headers = { 'Cache-Control': 'no-cache', Vary: askedLanguage ? 'Accept' : 'Accept, Accept-Language', ...NOT_LISTED, ...pageInline().headers };
  return send(req, res, 404, MIME['.html'], pageBody(language, askedLanguage, address), headers);
}

// The sitemap with the addresses of the stops and lines of the timetable
// (lib/page.js): all its files put together at once for each timetable, and
// kept as they are sent, without the addresses (which would take 65 MB in
// all of Germany, the files take 25 MB).
// Its stops are those something leaves in the coming week (#289): made anew
// for each timetable and each day.
let sitemaps = { of: undefined, day: null, files: [] };

/** The date of the timetable, YYYY-MM-DD: when its feed was published, else when it was imported; null without one. */
function timetableDate() {
  const { lastModified, importedAt } = timetable?.source ?? {};
  const date = new Date(lastModified ?? importedAt ?? NaN);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function serveSitemap(req, res, part) {
  const day = localDate(Date.now() / 1000);
  if (sitemaps.of !== timetable || sitemaps.day !== day) {
    const paths = timetable ? addressesNow().paths(facts(timetable).leavingWithin(day)) : [];
    sitemaps = { of: timetable, day, files: sitemapFiles(sitemapAt, paths, undefined, timetableDate(), config.language, { pages: config.searchPages, languages: config.sitemapLanguages }).map((xml) => keep(Buffer.from(xml))) };
  }
  const kept = sitemaps.files[part];
  if (!kept) return send(req, res, 404, MIME['.txt'], Buffer.from('not found\n'), { 'Cache-Control': 'no-cache' });
  return send(req, res, 200, MIME['.xml'], kept.body, { 'Cache-Control': 'no-cache' }, kept);
}

// The service worker keeps the files of the page for a start without a
// connection, per version of them (#363): it is sent with that version
// (pageVersion), worked out again when one of the files has changed, the
// operator's own icons with them.
let shellNow = null;
function shell() {
  const worker = path.join(config.publicDir, 'sw.js');
  const fileOf = (address) => own.files.get(address) ?? path.join(config.publicDir, address);
  // (a file that cannot be read counts as empty: the page and api/status do not fail with it)
  const stampOf = (file) => {
    try {
      const stat = fs.statSync(file);
      return `${stat.size}-${stat.mtimeMs}`;
    } catch {
      return 'none';
    }
  };
  const contentOf = (file) => {
    try {
      return fs.readFileSync(file);
    } catch {
      return Buffer.alloc(0);
    }
  };
  if (shellNow?.workerStamp !== stampOf(worker)) {
    const text = contentOf(worker).toString('utf8');
    let listed = [];
    try {
      listed = shellOf(text).filter((address) => address !== './');
    } catch {
      // (no service worker: no files of its own to keep, and none to send)
    }
    shellNow = { workerStamp: stampOf(worker), text, addresses: ['sw.js', 'index.html', ...PAGE_INLINE, ...listed], stamp: null };
  }
  const stamp = shellNow.addresses.map((address) => stampOf(fileOf(address))).join();
  if (shellNow.stamp !== stamp) {
    const version = pageVersion(build, new Map(shellNow.addresses.map((address) => [address, contentOf(fileOf(address))])));
    let body = null;
    try {
      body = Buffer.from(serviceWorker(shellNow.text, version, config.styleUrl));
    } catch {
      // (as above)
    }
    Object.assign(shellNow, { stamp, version, body, etag: body && etagOf(body), packed: null });
  }
  return shellNow;
}

function serveServiceWorker(req, res) {
  const now = shell();
  const { body, etag } = now;
  if (!body) return sendJson(req, res, 404, { error: 'not found' });
  const headers = { ETag: etag, 'Cache-Control': 'no-cache' };
  if (etagMatches(req, etag)) {
    res.writeHead(304, { ...headers, Vary: 'Accept-Encoding' });
    return res.end();
  }
  return send(req, res, 200, MIME['.js'], body, headers, (now.packed ??= keep(body)));
}

// The manifest of the installed app says what the instance is called, in its
// main language (lib/page.js). Put together once and again when the file has
// changed.
let manifest = null;

function serveManifest(req, res) {
  const file = path.join(config.publicDir, 'manifest.webmanifest');
  const stat = fs.statSync(file);
  const stamp = `${stat.size}-${stat.mtimeMs}`;
  if (manifest?.stamp !== stamp) {
    const body = Buffer.from(renderManifest(fs.readFileSync(file, 'utf8'), { language: config.language, texts: texts[config.language], siteName: config.siteName, areaName: config.areaName, siteDescription: config.siteDescription[config.language], fileVersions }));
    manifest = { stamp, body, etag: `"${crypto.createHash('sha1').update(body).digest('hex').slice(0, 16)}"` };
  }
  const headers = { ETag: manifest.etag, 'Cache-Control': 'no-cache' };
  if (etagMatches(req, manifest.etag)) {
    res.writeHead(304, { ...headers, Vary: 'Accept-Encoding' });
    return res.end();
  }
  return send(req, res, 200, MIME['.webmanifest'], manifest.body, headers);
}

/** @param url the address asked for, where a browser that asks for a page gets one if there is no file (serveMissing) */
function serveStatic(req, res, pathname, url = null) {
  const missing = () => (url && asksForPage(req) ? serveMissing(req, res, url) : sendJson(req, res, 404, { error: 'not found' }));
  const relative = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
  // (a file of the operator's own takes the place of the built-in one of that address)
  const file = own.files.get(relative.slice(1)) ?? path.join(config.publicDir, path.normalize(relative));
  // path.join resolves "..", so anything outside publicDir is a traversal attempt.
  if (!own.files.has(relative.slice(1)) && !file.startsWith(config.publicDir + path.sep)) return missing();
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    stat = null;
  }
  if (!stat?.isFile()) return missing();

  const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  const etag = `"${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`;
  // Always revalidate: that is one small request per file and this way a deploy shows up immediately.
  const headers = { ETag: etag, 'Cache-Control': 'no-cache' };
  if (etagMatches(req, etag)) {
    res.writeHead(304, COMPRESSIBLE.test(type) ? { ...headers, Vary: 'Accept-Encoding' } : headers);
    return res.end();
  }
  if (!COMPRESSIBLE.test(type)) return send(req, res, 200, type, fs.readFileSync(file), headers);
  if (compressed.get(file)?.etag !== etag) compressed.set(file, { etag, kept: keep(fs.readFileSync(file)) });
  const { kept } = compressed.get(file);
  return send(req, res, 200, type, kept.body, headers, kept);
}

// The vehicles of the whole area are the same for every browser, so compute
// them at most once a second; each request then picks its map section.
let vehicleCache = null;

/** When the realtime data in use are of, by the timestamp of their feed; null without any: what each answer with delays says of itself (#462). */
const realtimeAt = () => realtime.snapshot?.timestamp ?? null;

function vehicles() {
  const now = Math.floor(Date.now() / 1000);
  if (!vehicleCache || vehicleCache.now !== now) {
    const all = timetable.vehicles(now, realtime.snapshot);
    const counts = {};
    for (const v of all) counts[v.mode] = (counts[v.mode] ?? 0) + 1;
    vehicleCache = { now, realtime: realtimeAt(), counts, all, thinned: new Map() };
  }
  return vehicleCache;
}

// Where a screen cannot take every vehicle, a zoomed-out map shows a share of
// them (lib/thinning.js). The shares follow the number of vehicles under way
// and are worked out again after this many seconds, for each choice of kinds
// that a map shows.
const SHARES_S = 60;
let shareCache = { timetable: null, byKinds: new Map() };

/**
 * Which of the vehicles of this second an answer for a map at this zoom
 * holds: { shown, shares } as thinOut gives it, or null where nothing is left
 * out. Worked out once for each quarter of a zoom.
 * @param counted for each of MODES whether the map shows it
 */
function thinned(zoom, counted) {
  const cache = vehicles();
  if (shareCache.timetable !== timetable) shareCache = { timetable, byKinds: new Map() };
  const kinds = counted.reduce((bits, is, k) => bits | (is << k), 0);
  let known = shareCache.byKinds.get(kinds);
  const age = known ? cache.now - known.at : Infinity;
  if (age < 0 || age >= SHARES_S) shareCache.byKinds.set(kinds, (known = { at: cache.now, shares: sharesFor(cache.all, counted) }));
  const quarter = Math.floor(Math.min(ZOOM_ALL, Math.max(ZOOM_MIN, zoom)) * 4) / 4;
  const key = `${kinds}/${quarter}`;
  if (!cache.thinned.has(key)) cache.thinned.set(key, thinOut(cache.all, quarter, known.shares));
  return cache.thinned.get(key);
}

// What the page searches stops and lines in is the same for every browser and
// only changes with the timetable. Even compressed it is megabytes for a
// whole country, so it is put together and compressed once, and its ETag lets
// a browser that has it keep it. With it comes what finds the station that
// the list has at a place: the list has no ids.
let searchCache = null;

function searchList() {
  if (!searchCache) {
    const { list, stationAt } = timetable.searchList();
    const body = Buffer.from(JSON.stringify(list));
    searchCache = { body, etag: `"${crypto.createHash('sha1').update(body).digest('hex').slice(0, 16)}"`, packed: null, stationAt };
  }
  return searchCache;
}

/** Sends an answer that is kept, { body, etag }, or says that the browser has it. @param options as keep takes them */
function sendKept(req, res, answer, options) {
  const headers = { ETag: answer.etag, 'Cache-Control': 'no-cache', ...NOT_LISTED };
  if (etagMatches(req, answer.etag)) {
    res.writeHead(304, { ...headers, Vary: 'Accept-Encoding' });
    return res.end();
  }
  return send(req, res, 200, MIME['.json'], answer.body, headers, (answer.packed ??= keep(answer.body, options)));
}

// The stations the search suggests before anything is typed, for the first
// view of the instance (#257): written into every page as it is sent, as links
// to their pages, from which a search engine finds its way to the lines of
// each and on to all their stops. The page puts those of its own view in
// their place once the search is opened. Worked out once for each timetable,
// as the page does it from its list (public/nearby.js).
let nearbyCache = null;

function nearbySent() {
  if (!timetable) return [];
  if (nearbyCache?.timetable !== timetable) {
    const { stations, stationService, stationTown, towns } = timetable;
    const places = placesOf({
      count: stations.length,
      modes: MODES,
      lat: stations.map((station) => station.lat),
      lon: stations.map((station) => station.lon),
      kinds: stations.map((station) => station.modes.reduce((bits, mode) => bits | (1 << MODES.indexOf(mode)), 0)),
      service: stationService,
      townOf: stationTown,
    });
    // (the middle of the first view, and how far it reaches from there, as the page has it when it opens there)
    const [south, west, north, east] = config.view;
    const near = { lat: (south + north) / 2, lon: (west + east) / 2, km: kilometres(south, west, north, east) / 2 };
    const stops = nearby(places, near).map((i) => ({ name: stations[i].name, town: townToShow(stations[i].name, towns[stationTown[i]]?.name), path: addressesNow().stationPath(i) }));
    nearbyCache = { timetable, stops };
  }
  return nearbyCache.stops;
}

const inBox = (box, lat, lon) => lat >= box[0] && lat <= box[2] && lon >= box[1] && lon <= box[3];

function status() {
  return {
    // What is running (see describeBuild), where it comes from and, if one is
    // known, the newer release: { version, url }.
    version: build.version,
    commit: build.commit,
    // (of the page's files: an open page loads itself again once it differs from its own)
    pageVersion: shell().version,
    homepage,
    update: updates.update,
    now: Math.floor(Date.now() / 1000),
    timetable: {
      ...feed.status,
      feedLastModified: timetable?.source.lastModified ?? null,
      importedAt: timetable?.source.importedAt ?? null,
      trips: timetable?.tripCount ?? 0,
      validFrom: timetable?.dates[0] ?? null,
      validUntil: timetable?.dates.at(-1) ?? null,
    },
    // Route geometry from OpenStreetMap: number of routed hops and age of the OSM data.
    routes: { segments: timetable?.segmentCount ?? 0, osmFetchedAt: timetable?.source.osm ?? null },
    realtime: realtime.status,
    // What the instance covers: its area, or without one (Germany) the
    // rectangle around its stops, null until a timetable is loaded; its
    // operators, null for all.
    area: { name: config.areaName, bbox: areaInfo?.bbox ?? null, agencies: config.agencies?.map(({ name }) => name) ?? null },
    view: config.view,
  };
}

// What the page needs to know about the area and the map. With an area it
// does not change while the server runs. Without one (Germany), what the
// instance covers is its extent, the rectangle around its stops: known once a
// timetable is loaded, null until then, and new with every timetable.
let areaInfo = null;
let areaEtag = null;

function describeArea() {
  const bbox = config.area?.bbox ?? timetable?.bbox ?? null;
  areaInfo = bbox && {
    // What the instance calls itself, and the area it shows.
    siteName: config.siteName,
    name: config.areaName,
    // The operator's own title and description of the page, by language: null
    // for a language they have none in, and the page then words its own.
    siteTitle: config.siteTitle,
    siteDescription: config.siteDescription,
    bbox,
    view: config.view,
    // rings of [lat, lon]
    outline: config.areaOutline.map((ring) => ring.map(([lon, lat]) => [lat, lon])),
    // The zone all times are to be shown in.
    timeZone: config.timeZone,
    // The map behind the vehicles: a MapLibre style or raster tiles, the other is null.
    styleUrl: config.styleUrl,
    tileUrl: config.tileUrl,
    // HTML, set by the operator. A style names its sources itself; map is what to show besides.
    attribution: { map: config.tileAttribution, data: config.dataAttribution },
  };
  areaEtag = `"${crypto.createHash('sha1').update(JSON.stringify(areaInfo)).digest('hex').slice(0, 16)}"`;
}
describeArea();

// How far ahead api/journeys may be asked from (#429).
const SINCE_MAX_S = 366 * 86_400;
// How long api/connection waits for what a missed change leaves (#470): the search may be busy with another question,
// and the rest of the answer is there at once.
const MISSED_MS = 400;
/** A date asked for (yyyymmdd), or null for what is none. */
const dateOf = (text) => (/^20\d{6}$/.test(text ?? '') && addDays(text, 0) === text ? text : null);
// How many connections api/ways answers for at once, and how many vehicles api/vehicles is asked for by their trips (#438).
const WAYS_MAX = 8;
const VEHICLES_MAX = 60;

function handleApi(req, res, url) {
  if (url.pathname === '/api/status') return sendJson(req, res, 200, status());
  // (what a browser asks for at every start of the page, as its head says (lib/page.js), or else its script: the visit waits for that, #425)
  if (url.pathname === '/api/area') visits?.started(req);
  if (url.pathname === '/api/area' && areaInfo) {
    if (etagMatches(req, areaEtag)) {
      res.writeHead(304, { ETag: areaEtag, 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding' });
      return res.end();
    }
    return sendJson(req, res, 200, areaInfo, { ETag: areaEtag, 'Cache-Control': 'no-cache' });
  }
  // Nothing to answer from yet. The page words its own notice from state and
  // step; the message is for whoever reads the raw answer.
  if (!timetable) return sendJson(req, res, 503, { state: feed.status.state, step: feed.status.step, message: feed.status.message });

  const now = Math.floor(Date.now() / 1000);
  switch (url.pathname) {
    // ?bbox=south,west,north,east limits the answer to a map section;
    // ?detail=lite sends two knots per vehicle instead of its route geometry,
    // and ?detail=minimal less still: what a map needs for a dot for each.
    // Without a map section the answer is always a reduced one: the full
    // geometry of every vehicle is more than any client should ask for.
    //
    // ?zoom= is the zoom of the map the answer is for. Where a screen at that
    // zoom cannot take every vehicle, the answer is thinned out
    // (lib/thinning.js) and says of which kinds it holds what share. Without
    // a zoom nothing is left out.
    // ?modes=bus,tram,… are the kinds of transport a map shows: the answer
    // has no others, and where it is thinned out they take no room.
    // A line (?line=, &mode=, &agency= as /api/line takes them) and a vehicle
    // (?vehicle=<id>) are in the answer whatever is left out: what a visitor
    // has picked stays on the map. The vehicle also where it has gone out of
    // the map section: the page keeps it in sight (#411). With ?lines=1 so are
    // all vehicles of the lines of those: what a connection takes (#430).
    case '/api/vehicles': {
      realtime.touch();
      const { now: at, realtime: feedTime, counts, all } = vehicles();
      const box = parseBox(url.searchParams.get('bbox'));
      const detail = url.searchParams.get('detail');
      const reduced = !box || detail === 'lite' || detail === 'minimal';
      const zoom = url.searchParams.get('zoom') ?? '';
      const only = url.searchParams.get('modes')?.split(',');
      const counted = MODES.map((mode) => !only || only.includes(mode));
      const wanted = new Set(MODES.filter((mode, k) => counted[k]));
      const thin = /^\d+(\.\d+)?$/.test(zoom) ? thinned(Number(zoom), counted) : null;
      const line = url.searchParams.has('line') ? timetable.lineNumber({ name: url.searchParams.get('line'), mode: url.searchParams.get('mode') ?? '', agency: url.searchParams.get('agency') ?? '' }, parsePlace(url.searchParams.get('at'))) : undefined;
      // (as many as those a list of connections takes, #438)
      const picked = url.searchParams.getAll('vehicle').slice(0, VEHICLES_MAX).map((id) => /^(.+)_(\d{8})$/.exec(id)).map((id) => ({ t: timetable.tripIndex.get(id?.[1]), date: id?.[2] })).filter(({ t }) => t !== undefined);
      const whole = tripLines(url.searchParams.get('lines') === '1' ? picked : []);
      const list = [];
      for (let i = 0; i < all.length; i++) {
        const v = all[i];
        const chosen = picked.some(({ t, date }) => v.is(t, date));
        if (box && !chosen && !inBox(box, v.lat, v.lon)) continue;
        const left = !wanted.has(v.mode) || (thin && !thin.shown[i]);
        if (left && v.lineIndex !== line && !whole.has(v.lineIndex) && !chosen) continue;
        list.push(v);
      }
      // (kinds: those the timetable has, for which the page shows chips; rides: those a rider can leave out of connections)
      const head = { now: at, realtime: feedTime, counts, thinned: thin?.shares ?? {}, kinds: timetable.kinds, rides: timetable.rides };
      // The smallest form: a column for each property of all vehicles, and
      // where each is now and how far it gets in LITE_AHEAD_S, as whole
      // numbers of 1e-5 degrees. Not where it goes, which a dot does not say.
      // About half of what an object for each comes to.
      if (detail === 'minimal') {
        const where = [];
        for (const v of list) {
          const [, lat, lon, , aheadLat, aheadLon] = lite(v, at);
          const [iLat, iLon] = [Math.round(lat * 1e5), Math.round(lon * 1e5)];
          where.push(iLat, iLon, Math.round(aheadLat * 1e5) - iLat, Math.round(aheadLon * 1e5) - iLon);
        }
        return sendJson(req, res, 200, {
          ...head,
          ahead: LITE_AHEAD_S,
          vehicles: { id: list.map((v) => v.id), line: list.map((v) => v.line), mode: list.map((v) => v.mode), delay: list.map((v) => v.delay), unit: list.map((v) => v.unit ?? null), at: where },
        });
      }
      // (unit: only there for trains that run coupled, and then the same for each of them)
      return sendJson(req, res, 200, { ...head, vehicles: list.map((v) => ({ id: v.id, line: v.line, mode: v.mode, to: v.to, delay: v.delay, unit: v.unit, knots: reduced ? lite(v, at) : v.knots })) });
    }

    case '/api/stations': {
      const box = parseBox(url.searchParams.get('bbox'));
      return sendJson(req, res, 200, box ? timetable.stations.filter((s) => inBox(box, s.lat, s.lon)) : timetable.stations);
    }

    // All stations and lines at once, for the search of the page, which
    // happens in the browser: what somebody types is nothing the server gets
    // to see.
    case '/api/search':
      return sendKept(req, res, searchList());

    // The footpaths around a stop, for the page to find the walk from where
    // its visitor is by itself (#449): it says only in which square of about
    // a kilometre the stop next to them is.
    case '/api/footpaths': {
      const [lat, lon] = parsePlace(url.searchParams.get('at')) ?? [];
      if (!(Math.abs(lat) < 90 && Math.abs(lon) <= 180)) return sendJson(req, res, 400, { error: 'at is needed' });
      return sendKept(req, res, ownWalks.answer(squareOf({ lat, lon }), reachStep(Number(url.searchParams.get('reach')))), { seldom: true });
    }

    // The vehicles of one line that are under way. A line is named as
    // /api/search lists it: by name, mode and agency together.
    case '/api/line': {
      // (of the lines of a name in places apart, the one at the place asked for, #152)
      const line = { name: url.searchParams.get('name') ?? '', mode: url.searchParams.get('mode') ?? '', agency: url.searchParams.get('agency') ?? '' };
      const index = timetable.lineNumber(line, parsePlace(url.searchParams.get('at')));
      if (index === undefined) return sendJson(req, res, 404, { error: 'line not found' });
      const { now: at, realtime: feedTime, all } = vehicles();
      realtime.touch();
      // (where it runs, asked for once: when the page opens the line, #148)
      const route = url.searchParams.get('route') === '1' ? { route: timetable.lineRoute(index, at) } : {};
      // (opened from a trip, the way of its stops that trip goes, #256)
      const trip = timetable.tripIndex.get(/^(.+)_\d{8}$/.exec(url.searchParams.get('trip') ?? '')?.[1]);
      const way = trip === undefined ? {} : { way: Math.max(0, timetable.wayOfTrip(index, trip)) };
      const path = addressesNow().linePath(index);
      visitOpened(req, res, url, path, (language, words) => addressesNow().lineWords(index, language, words).title);
      // (and what the timetable says of it beyond the minute, #289)
      return sendJson(req, res, 200, { now: at, realtimeAt: feedTime, ...timetable.lineVehicles(index, all, stopAddress), facts: facts(timetable).line(index, at), path, ...route, ...way });
    }

    case '/api/trip': {
      // id = <trip_id>_<service day yyyymmdd>, as handed out by /api/vehicles
      // and /api/departures. The trip_id itself may contain underscores.
      const match = /^(.+)_(\d{8})$/.exec(url.searchParams.get('id') ?? '');
      const trip = match && timetable.trip(match[1], match[2], realtime.snapshot);
      if (!trip) return sendJson(req, res, 404, { error: 'trip not found' });
      realtime.touch();
      // (its address, #178, and the visit of it where the page opens it)
      const number = timetable.tripIndex.get(match[1]);
      const address = addressesNow().tripPath(number, match[2]);
      visitOpened(req, res, url, address, (language, words) => addressesNow().tripWords(number, match[2], language, words).title);
      return sendJson(req, res, 200, { now, realtimeAt: realtimeAt(), ...trip, address });
    }

    case '/api/address': {
      // What the address of a stop, a line or a trip names now (#37, #178), for the page at it.
      const asked = url.searchParams.get('path') ?? '';
      const named = addressed(asked);
      if (!named) {
        // (of the two stops of connections the one that is not there, for the page to look for: #430; the code of one says no name)
        const { from, to } = parseAddress(asked.toLowerCase()) ?? {};
        const gone = to ? [from, to].map(({ name, number }) => stopPath(name, number)).find((path) => !addressed(path)) : undefined;
        return sendJson(req, res, 404, { error: 'not found', gone });
      }
      return sendJson(req, res, 200, addressAnswer(named));
    }

    case '/api/departures': {
      // A station is named by its id, or by its place as /api/search lists it.
      const at = parsePlace(url.searchParams.get('at'));
      const station = at ? searchList().stationAt(...at) : url.searchParams.get('station');
      // (only the lines and directions chosen, where some are: public/choice.js, #164)
      // (opened from a trip, from its arrival there, with the stops close by: #428)
      const answer = departuresAnswer(station ?? '', now, { chosen: readChoice(url.searchParams.get('lines')), directions: url.searchParams.get('directions') === '1', lines: url.searchParams.get('list') === 'lines', later: url.searchParams.get('later') === '1', arrival: askedArrival(url.searchParams), near: url.searchParams.get('near') === '1', pace: paceOf(url.searchParams.get('pace')), walk: walkOf(url.searchParams.get('walk')) });
      if (!answer) return sendJson(req, res, 404, { error: 'station not found' });
      realtime.touch();
      visitOpened(req, res, url, answer.path, (language, words) => stopTitle(answer.name, words, townToShow(answer.name, answer.town)));
      return sendJson(req, res, 200, answer);
    }

    case '/api/journeys': {
      // The connections from one station to another (#429): ?from=&to= their
      // ids as /api/departures takes them, &change= the rider's minutes to
      // change as there, &pace= their walking pace in km/h, &walk= how many
      // minutes a walk may take at most, &without= the kinds of transport
      // left out (RIDES, separated by commas), &since= leaving no earlier (epoch
      // seconds; now where it is earlier or none); &arrive= there by then,
      // &before= leaving before then, &last= the last ones of the night from
      // this date to the next (#470). Where a rider goes is theirs: nothing
      // of it is logged.
      const params = url.searchParams;
      const { from, to, status, error } = endsAsked(params);
      if (error) return sendJson(req, res, status, { error });
      realtime.touch();
      // (a year ahead at the most: beyond it no timetable runs, nor can the clock name a day)
      const timeOf = (name) => Math.min(now + SINCE_MAX_S, Math.max(now, Math.floor(Number(params.get(name))) || 0));
      const since = timeOf('since');
      const arriveBy = Number(params.get('arrive')) > 0 ? timeOf('arrive') : null;
      const before = Number(params.get('before')) > 0 ? timeOf('before') : null;
      const night = arriveBy === null && before === null ? dateOf(params.get('last')) : null;
      // (before a list from a time to come there may be others, from now on: the search is not told what is now)
      const earlier = since > now && arriveBy === null && before === null && night === null ? { earlier: since - (since % 60) } : {};
      // (searched in the thread, which may take a second; the answer in the names of the timetable it was searched in)
      journeys.ask({ from, to, since, ...setIn(params), arriveBy, before, night }, realtime.snapshot).then(
        (answer) => sendJson(req, res, 200, journeysAnswer({ ...answer, ...earlier }, from, to, now)),
        () => sendJson(req, res, 503, { error: 'the search for connections is not available just now' }),
      ).catch((err) => log(`Journeys: the answer could not be sent: ${err.message}`));
      return;
    }

    case '/api/connection': {
      // One connection as it is now (#430), by its rides (readRides in
      // lib/connection.js): ?rides=&from=&to= between which stations, and
      // &change=, &pace=, &walk= and &without= as for /api/journeys. Nothing of it is logged either.
      const rides = readRides(url.searchParams.get('rides'));
      if (!rides) return sendJson(req, res, 400, { error: 'rides are needed' });
      const { from, to, status, error } = endsAsked(url.searchParams);
      if (error) return sendJson(req, res, status, { error });
      realtime.touch();
      connectionAnswer(rides, { from, to, ...setIn(url.searchParams) }, now).then(
        (answer) => (answer ? sendJson(req, res, 200, answer) : sendJson(req, res, 404, { error: 'connection not found' })),
      ).catch((err) => log(`Connection: the answer could not be sent: ${err.message}`));
      return;
    }

    case '/api/ways': {
      // The ways of several connections between the same two stations, for a
      // map that shows all those of a list (#438): ?rides= once for each, with
      // &from=, &to= and &pace= as for /api/connection. Nothing of it is logged.
      const asked = url.searchParams.getAll('rides').map(readRides);
      if (!asked.length || asked.length > WAYS_MAX || asked.includes(null)) return sendJson(req, res, 400, { error: 'rides are needed' });
      const { from, to, status, error } = endsAsked(url.searchParams);
      if (error) return sendJson(req, res, status, { error });
      return sendJson(req, res, 200, waysOf(timetable, asked.map(numbered), { from, to, pace: paceOf(url.searchParams.get('pace')) }, walkWays));
    }

    default:
      return sendJson(req, res, 404, { error: 'not found' });
  }
}

/**
 * The two stations that connections are asked for between (?from=&to=): their
 * ids, or their places as a stop of the page's search has one, as
 * /api/departures takes both. { from, to } by their numbers, or { status,
 * error } to answer with.
 */
function endsAsked(params) {
  const [fromId, toId] = [params.get('from'), params.get('to')].map((asked) => {
    const at = parsePlace(asked);
    return at ? searchList().stationAt(...at) ?? 'none there' : asked;
  });
  if (!fromId || !toId) return { status: 400, error: 'from and to are needed' };
  if (fromId === toId) return { status: 400, error: 'from and to are the same' };
  const [from, to] = [stationFor(timetable, fromId), stationFor(timetable, toId)];
  return from === null || to === null ? { status: 404, error: 'station not found' } : { from, to };
}

const server = http.createServer((req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      return res.end();
    }
    // (a path that begins with "//" is a path too, not the name of a host; any path is answered in its clean form)
    const url = new URL(req.url.startsWith('/') ? `http://localhost${req.url}` : req.url, 'http://localhost');
    const clean = cleanPath(url.pathname);
    if (clean !== url.pathname) return moved(res, url.pathname, `${clean}${url.search}`);
    if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
    // The page in the main language has one address, the plain one (#287): an
    // address that asks for it by ?lang= sends the browser there, with the
    // rest of what it asks as it was written – where the plain address shows
    // it in that language all the same, as to a search engine, which names no
    // language. A browser that asks for another one keeps the language its
    // address asks for: a wall screen set up in the main language (#391), a
    // choice in a browser that keeps none (#392).
    const page = url.pathname === '/' || url.pathname === '/index.html' || OF_ADDRESS.test(url.pathname);
    if (page && url.searchParams.get('lang') === config.language && languageFor(req.headers['accept-language'], config.language) === config.language) {
      return moved(res, url.pathname, `${url.pathname}${withoutLanguage(url.search)}`, { Vary: 'Accept-Language' });
    }
    if (url.pathname === '/' || url.pathname === '/index.html') return servePage(req, res, url);
    if (url.pathname === '/manifest.webmanifest') return serveManifest(req, res);
    if (url.pathname === '/sw.js') return serveServiceWorker(req, res);
    // Where a page names no icon, browsers and search engines ask for this
    // one, and Google's asks for it also where the page does: the icon of
    // the app, own or built-in, a PNG as a favicon may be.
    if (url.pathname === '/favicon.ico') return serveStatic(req, res, '/icons/icon-192.png');
    if (url.pathname === '/robots.txt') return send(req, res, 200, MIME['.txt'], Buffer.from(robotsTxt(sitemapAt)), { 'Cache-Control': 'no-cache' });
    const sitemap = /^\/sitemap(?:-(\d{1,4}))?\.xml$/.exec(url.pathname);
    if (sitemap && sitemapAt) return serveSitemap(req, res, Number(sitemap[1] ?? 0));
    // (in capitals as well: the address is looked up in small letters, and sent on to its own)
    if (OF_ADDRESS.test(url.pathname)) return serveAddress(req, res, url);
    return serveStatic(req, res, decodeURIComponent(url.pathname), url);
  } catch (err) {
    // A URL that cannot be decoded is the client's mistake and not worth a log
    // line: any scanner could fill the log with them.
    const malformed = err instanceof URIError || err.code === 'ERR_INVALID_URL';
    if (!malformed) log(`Error handling ${req.method} ${publicPath(req.url)}: ${err.stack ?? err}`);
    if (!res.headersSent) res.writeHead(malformed ? 400 : 500);
    res.end();
  }
});

server.on('error', (err) => {
  // E.g. the port is taken, or NETNOU_HOST is not an address of this machine.
  console.error(`Cannot listen on ${config.host ? `${config.host}, ` : ''}port ${config.port}: ${err.message}`);
  process.exit(1);
});

server.listen(config.port, config.host, () => {
  // The port actually bound (NETNOU_PORT=0 lets the system pick one). Listening on
  // all interfaces, localhost is the address to try first.
  const { port } = server.address();
  const host = !config.host ? 'localhost' : config.host.includes(':') ? `[${config.host}]` : config.host;
  log(`Netnou listening on http://${host}:${port}, ${config.area ? `area ${config.areaName || 'custom area'} (${config.area.bbox.join(',')})` : `the whole feed${config.areaName ? ` (${config.areaName})` : ''}`}${config.agencies ? `, operators: ${config.agencies.map(({ name }) => name).join(', ')}` : ''}`);
  feed.start().catch((err) => {
    log(`Timetable: cannot start: ${err.message}`);
    process.exit(1);
  });
  updates.start();
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    log(`${signal} received, shutting down`);
    // (the visits that wait for their page to start are told of now)
    const told = visits?.stop();
    server.close(async () => {
      await told;
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
