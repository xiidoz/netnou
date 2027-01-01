// The page itself is not run here – that takes a browser. These tests keep in
// step what has to agree across files: the languages (i18n.js, locales/, sw.js),
// the keys of the texts (locales/, app.js, index.html) and the mode ids (server,
// page, style sheet). i18n.js needs no browser and is run as it is.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { ATTRIBUTES, commaOf, dayOf, dayStartOf, formatDayAhead, formatMonthName, formatDayNear, formatKm, formatNumber, formatsFrom, formatTime, formatWhen, isolatedEach, LANGUAGES, languageToOffer, listedIn, loadLanguage, pageTexts, pickLanguage, plainLocale, READMES, RIGHT_TO_LEFT_CODES, sentInAnother, setTimeZone, t, textDirection, textsIn, textsOf, timeRange, withoutIsolates, withPlainMarks } from '../public/i18n.js';
import { serviceDayStart, setTimeZone as setServerZone } from '../server/lib/time.js';
import en from '../public/locales/en.js';
import { languageFound, languageOrder, nameAlone, nameIn, secondName } from '../public/languages.js';
import { parseAddress, placeAsked } from '../public/address.js';
import { metres as metresBetween } from '../public/favourites.js';
import { nearestWay, placeStopNames } from '../public/strands.js';
import * as panel from '../public/panel.js';
import { PAGE_INLINE, PAGE_MODULES, languageFor } from '../server/lib/page.js';
import { heartMark } from '../public/stops.js';
import { MODES, packed } from '../server/lib/timetable.js';

const publicDir = new URL('../public/', import.meta.url);
const read = (file) => fs.readFileSync(new URL(file, publicDir), 'utf8');

// Keys that are put together while the page runs, by what they start with. The
// rest of each is checked where it comes from (mode.<id>: see the mode ids below).
const DYNAMIC_KEYS = ['mode.', 'address.kind.', 'badge.kind.', 'kind.listed.', 'kind.listedPartly.'];

// A comment or a string literal. Good enough for the code as it is written
// here: no regular expression in it contains a quote or two slashes, and no
// template literal contains another one.
const TOKEN = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g;
const withoutComments = (source) => source.replace(TOKEN, (token) => (token.startsWith('/') ? '' : token));

const shell = /const SHELL = \[([^\]]*)\]/.exec(read('sw.js'))[1].match(/'[^']+'/g).map((entry) => entry.slice(1, -1));
const codes = LANGUAGES.map(([code]) => code);
const placeholders = (text) => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]))].sort();
const arrayIn = (source, name) => new RegExp(`const ${name} = \\[([^\\]]*)\\]`).exec(source)[1].match(/'[^']+'/g).map((entry) => entry.slice(1, -1));

/**
 * Runs first.js as a browser does before it draws the page, and returns what
 * the script has put on the root of the page.
 * @param lang     the language the page came in
 * @param search   the query of its address
 * @param stored   what the browser has kept, by its key
 * @param browser  the languages of the browser, most wanted first
 * @param dark     whether the device has the dark scheme
 * @param blocked  whether the browser refuses to keep or tell anything
 */
function firstRoot({ lang = 'en', search = '', stored = {}, browser = [], dark = false, blocked = false } = {}) {
  const root = { lang, dir: textDirection(lang), dataset: { languages: codes.join(' '), rtl: RIGHT_TO_LEFT_CODES.join(' ') } };
  const getItem = (key) => {
    if (blocked) throw new Error('blocked');
    return stored[key] ?? null;
  };
  const document = { documentElement: root, baseURI: 'https://karte.example.org/live/', head: { appendChild: (node) => node }, createElement: () => ({}), querySelector: () => null };
  const context = { document, location: { search }, navigator: { languages: browser }, localStorage: { getItem }, matchMedia: () => ({ matches: dark }), URL, URLSearchParams };
  context.window = context;
  vm.runInNewContext(read('first.js'), context);
  return root;
}
const firstScript = (options) => firstRoot(options).dataset;

test("a board's narrow row has the same rules by the board's width and by its width in its type (style.css)", () => {
  const css = read('style.css');
  const rules = (query) => {
    const start = css.indexOf(`@container ${query} {`);
    assert.ok(start >= 0, query);
    const end = css.indexOf('\n}\n', start);
    return css.slice(css.indexOf('{', start) + 1, end).replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((line) => line.trim()).filter(Boolean);
  };
  assert.deepEqual(rules('rows (max-width: 21em)'), rules('board (max-width: 520px)'));
});

// The page changes the address in the bar when a stop or a line is opened
// (#37): its own files and data are found from where the instance is all the
// same, which first.js makes the base of the page, as a whole address.
test('first.js keeps where the instance is as the base of the page, also at the address of a stop', () => {
  for (const sent of [null, { href: '../' }]) {
    const made = [];
    const document = { documentElement: { lang: 'de', dataset: { languages: codes.join(' ') } }, baseURI: 'https://karte.example.org/live/', head: { appendChild: (node) => made.push(node) && node }, createElement: () => ({}), querySelector: (selector) => (selector === 'base' ? sent : null) };
    const context = { document, location: { search: '' }, navigator: { languages: [] }, localStorage: { getItem: () => null }, matchMedia: () => ({ matches: false }), URL, URLSearchParams };
    context.window = context;
    vm.runInNewContext(read('first.js'), context);
    assert.equal((sent ?? made[0]).href, 'https://karte.example.org/live/');
    assert.equal(made.length, sent ? 0 : 1);
  }
});

test('the service worker precaches files that exist', () => {
  assert.ok(shell.length > 0);
  for (const file of shell) assert.ok(fs.existsSync(new URL(file === './' ? 'index.html' : file, publicDir)), `${file} in SHELL of sw.js does not exist`);
  for (const file of ['app.js', 'i18n.js', 'search.js']) assert.ok(shell.includes(file), `${file} is missing in SHELL of sw.js`);
  // (the style sheets and the first script come within the page, which is in the shell)
  for (const file of PAGE_INLINE) assert.ok(!shell.includes(file), `${file} comes within the page and need not be in SHELL of sw.js`);
});

// A browser paints the page once it has its style sheets and has run the
// script it waits for. The server writes them into the page as it sends it
// (PAGE_INLINE in server/lib/page.js), so that no request for them comes
// before the first paint; index.html names them as files all the same.
test('what the page waits for before it paints is what the server writes into it', () => {
  const html = read('index.html');
  const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]*)">/g)].map(([, file]) => file);
  const waited = [...html.matchAll(/<script src="([^"]*)"><\/script>/g)].map(([, file]) => file);
  assert.deepEqual(PAGE_INLINE.toSorted(), [...sheets, ...waited].sort());
  for (const file of PAGE_INLINE) {
    assert.ok(fs.existsSync(new URL(file, publicDir)), `${file} does not exist`);
    // (what is between the tags must not end them)
    assert.doesNotMatch(read(file), /<\/(style|script)/i, `${file} would end its own tag`);
  }
});

// The search runs in a thread of its own, which the page starts by the name
// of its script. An installed app has that script with the others.
test('the thread the page starts is a script of its own that is precached', () => {
  const started = [...withoutComments(read('app.js')).matchAll(/new Worker\('([^']+)', \{ type: 'module' \}\)/g)].map(([, file]) => file);
  assert.deepEqual(started, ['search-worker.js']);
  for (const file of started) assert.ok(shell.includes(file), `${file} is missing in SHELL of sw.js`);
  // (it fetches the list from where the page has its data)
  // (a limit until the answer begins, shorter where a list is kept, #367, and a longer one for the list itself)
  const worker = withoutComments(read('search-worker.js'));
  assert.match(worker, /let limit = setTimeout\(\(\) => asking\.abort\(\), 20_000\);\s*try \{\s*const res = await fetch\('api\/search', \{ signal: asking\.signal,/);
  assert.match(worker, /limit = setTimeout\(\(\) => asking\.abort\(\), 120_000\);/);
});

// The search keeps its list for a search without a connection (search-worker.js,
// #367): the page says whether its connection is known to be lost, and a stop
// the search found, which opens by its place, opens what the page holds of it.
test('the search is told whether the connection is known to be lost, and a stop it found opens what the page holds of it without one', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /finder\.postMessage\(\{ turn, query: search\.field\.value, near: from && state\.asking\.end === 'goal' \? null : near, view, limits, modeNames: modeNames\(\), favourites, lost: connectionLost\(\), from, above: search === cardSearch && !state\.adding && savedShown\(\)\.length \? 1 : 0 \}\);/);
  assert.match(app, /selection\.type === 'station' && Boolean\(selection\.at\?\.name\) && board === null && kept\.data\?\.name === selection\.at\.name\s*&& metres\(kept\.data\.lat, kept\.data\.lon, selection\.at\.lat, selection\.at\.lon\) <= SAME_PLACE_M\);\s*const held = \[\.\.\.visited\]\.find\(\(\[, kept\]\) => same\(kept\)\);/);
  // (at the same place: a stop of the same name 300 m away is another, #299)
  assert.match(app, /const SAME_PLACE_M = 25;/);
  const worker = withoutComments(read('search-worker.js'));
  assert.match(worker, /const KEPT_WAIT_MS = 3000;/);
  assert.match(worker, /fetch\('api\/search', \{ signal: asking\.signal, cache: 'no-store', headers: tag \? \{ 'If-None-Match': tag \} : \{\} \}\)/);
});

// The service worker keeps what the map needs to start (sw.js, "the map", #366);
// where it did not serve the page, as at the first visit, the page lists the
// files it fetched, once the map has drawn with the server's style.
test('the page lists the files of other servers it fetched for its service worker, once, when the map has drawn with the server\'s style', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /if \(area\.styleUrl && !mapStyled\) \{\s*mapStyled = true;\s*map\.on\('idle', sayMapFiles\);\s*\}/);
  assert.match(app, /navigator\.serviceWorker\.addEventListener\('controllerchange', sayMapFiles\);/);
  // (and at a start without a connection, the map shows the area as held, with its style, before the server answers; as
  // it answers, the map stays where it is, its style and credits where the style is the same)
  assert.match(app, /if \(stored && !state\.areaShown\) showStoredArea\(stored\);/);
  assert.match(app, /function showStoredArea\(stored\) \{\s*try \{\s*showArea\(stored\.area, null\);\s*mapHeld = true;\s*\} catch \(err\) \{\s*console\.warn\('held area not shown:', err\);/);
  // (and wherever the server cannot say it: the connection lost before it answered, or no timetable yet)
  assert.match(app, /const waiting = state\.areaKnown \? null : await loadArea\(\);\s*if \(waiting && !state\.areaShown\) showHeldArea\(\);/);
  assert.match(app, /if \(state\.bannerOfServer\) showBanner\(null\);\s*if \(!state\.areaShown\) showHeldArea\(\);/);
  // (a part of the map's setup that failed, not one of its tiles: set up anew, whole, as the server answers)
  assert.match(app, /map\.on\('error', \(event\) => \{\s*if \(!event\.tile\) mapUnset = true;\s*console\.error\(event\.error \?\? event\);/);
  assert.match(app, /holdArea\(area, state\.clockOffset\);\s*heldClock = state\.clockOffset;\s*showArea\(area, about\);\s*state\.areaKnown = true;/);
  assert.match(app, /if \(!again\) \{\s*state\.viewAsked = OPENED_AS_DISPLAY && Boolean\(usable\);/);
  assert.match(app, /function setMapStyle\(area\) \{\s*if \(\(area\.styleUrl \?\? area\.tileUrl\) === mapStyleShown && !mapUnset\) return;\s*if \(mapUnset\) map\.setStyle\(null\);\s*mapUnset = false;\s*mapStyleShown = area\.styleUrl \?\? area\.tileUrl;\s*map\.setStyle\(area\.styleUrl \?\? rasterStyle\(area\.tileUrl\), \{ transformStyle:/);
  // (and where it failed after the area came, as a style still on its way at a start without a connection: anew at a good
  // poll, a few times at most, a minute apart)
  assert.match(app, /if \(mapUnset && mapHeld && areaAnswer && mapRetries < MAP_RETRIES && !\(Date\.now\(\) - mapRetriedAt < MAP_RETRY_MS\)\) \{\s*mapRetries \+= 1;\s*mapRetriedAt = Date\.now\(\);\s*setMapStyle\(areaAnswer\);/);
  // (the details the page was sent with, on the map as held; and again with the server's area)
  assert.match(app, /if \(state\.sentOpened && open\?\.unplaced && !open\.left && open\.path === here\(\)\) \{\s*placeSent\(open\);\s*open\.unplaced = true;/);
  assert.match(app, /if \(!again\) \{\s*map\.addControl\(new AttributionControl\(/);
  assert.match(app, /map\.on\('moveend', \(\) => \{\s*if \(!state\.areaShown\) return;/);
  // (to each service worker that serves the page: one that takes over from an older one as well)
  assert.match(app, /if \(!worker \|\| worker === mapFilesTold \|\| !mapStyled \|\| !map\.loaded\(\)\) return;\s*mapFilesTold = worker;\s*worker\.postMessage\(\{ mapFiles: performance\.getEntriesByType\('resource'\)\.map\(\(entry\) => entry\.name\)\.filter\(\(name\) => !name\.startsWith\(`\$\{location\.origin\}\/`\)\) \}\);/);
});

// On a train the connection comes back for seconds between tunnels, often
// without the browser noticing: while it fails, the page tries again soon, the
// open details first, each try given TRY_MS for its answer to begin (#365).
test('while the connection fails, the page tries again 2, 4 and 8 s after a try began and then every 10 s, the open details first; with a connection as before', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /const TRY_MS = 8000;/);
  assert.match(app, /const RETRY_MS = \[2000, 4000, 8000, 10_000\];/);
  assert.match(app, /const step = RETRY_MS\[Math\.min\(tries, RETRY_MS\.length\) - 1\];\s*return Math\.max\(0, begun \+ step \* \(0\.8 \+ Math\.random\(\) \* 0\.4\) - Date\.now\(\)\);/);
  assert.match(app, /function failingNow\(\) \{\s*return connectionLost\(\) \|\| Boolean\(state\.selection\?\.failing\);/);
  // (the tries in a row while no answer comes at all: the details' sooner only then, not for an answer that is an error)
  assert.match(app, /answered = true;\s*await further;\s*if \(state\.selection !== selection \|\| selection\.turn !== turn\) return;\s*selection\.unanswered = false;\s*detailTries = 0;\s*if \(connectionLost\(\)\) poll\(\);\s*const another = [^;]*;\s*if \(data && !another\) \{/);
  assert.match(app, /if \(state\.selection === selection && selection\.turn === turn\) \{\s*if \(!answered\) selection\.unanswered = true;\s*disconnected\(selection\);\s*\}/);
  // (the map's own count, which its answers end, as they end the details': the connection has worked since)
  assert.match(app, /delay = RETRY_LOADING_MS;\s*mapTries = 0;\s*detailTries = 0;\s*\} else if \(res\.ok\) \{\s*mapTries = 0;\s*detailTries = 0;/);
  assert.match(app, /delay = retryIn\(begun, \+\+mapTries\);\s*const open = state\.selection;\s*if \(open\?\.failing && !open\.left && !open\.asking && !document\.hidden\) \{\s*open\.unanswered = true;\s*clearTimeout\(panelTimer\);\s*panelTimer = setTimeout\(loadSelection, delay\);\s*\}\s*\}\s*if \(!document\.hidden\) pollTimer = setTimeout\(poll, delay\);/);
  // (the map's question waits for the open details' while they try and no answer comes, and follows any answer of theirs)
  assert.match(app, /async function poll\(\) \{\s*clearTimeout\(pollTimer\);\s*if \(detailsFirst\(\)\) \{\s*if \(!document\.hidden\) pollTimer = setTimeout\(poll, POLL_MS\);\s*return;\s*\}/);
  assert.match(app, /return connectionLost\(\) && Boolean\(open\?\.failing && open\.unanswered\) && !open\.left && \(Boolean\(open\.asking\) \|\| Date\.now\(\) - open\.askedAt < DETAILS_FIRST_MS\);/);
  assert.match(app, /const begun = \(selection\.askedAt = Date\.now\(\)\);\s*let answered = false;/);
  assert.match(app, /if \(document\.hidden\) return;\s*startAsking\(\);\s*loadSelection\(\);\s*poll\(\);/);
  // (and the details first when the browser is online again: theirs is the handler added first)
  assert.ok(app.indexOf("addEventListener('online', () => {") < app.indexOf("window.addEventListener('online', poll);"));
});

// A stop's answer holds its next 40 departures; while the connection is lost,
// those after them that the page asked for now and then move up (#364).
test('a stop asks for its departures after those listed now and then, keeps them between, and its lists show them where the connection is lost', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /const LATER_MS = 5 \* 60_000;/);
  assert.match(app, /return selection\.type === 'station' && !first && \(selection\.laterLines !== choiceValue\(lines\) \|\| !\(Date\.now\(\) - selection\.laterAt < LATER_MS\)\);/);
  // (not with the first question, which comes as small as before; right after its answer; of all lines where they can be shown)
  assert.match(app, /const pause = selection\.busy \? [^;]* : selection\.failing && selection\.unanswered \? retryIn\(begun, \+\+detailTries\) : selection\.laterSoon \? LATER_FIRST_MS : delaysDue\(selection\) \? RETRY_NO_REALTIME_MS : selection\.type === 'journeys' \? JOURNEYS_REFRESH_MS : PANEL_REFRESH_MS;/);
  assert.match(app, /\(state\.view === 'lines' \|\| \(later && !FIXED\)\) && state\.board === null \? '&list=lines' : ''/);
  assert.match(app, /\$\{later \? '&later=1' : ''\}`;/);
  assert.match(app, /connected\(selection, data\);\s*if \(selection\.type === 'station'\) keepLater\(selection, data\);/);
  // (the further stops of a board likewise, each by its own time)
  assert.match(app, /const later = Boolean\(known\.departures\) && !\(Date\.now\(\) - known\.laterAt < LATER_MS\);/);
  assert.match(app, /if \(later\) \{\s*known\.laterAt = Date\.now\(\);\s*answer\.laterNow = answer\.now;\s*\} else if \(known\.departures\?\.later\) \{\s*answer\.later = known\.departures\.later;/);
  // (a board's lists, whether the delays shown are old, and a start at the map that opens what lies ahead, with them)
  assert.match(app, /heldDepartures\(entry\.known\.departures, now\(\), true, entry\.known\.departures\.departures\.length \|\| Infinity\);/);
  assert.match(app, /const listOf = heldShown\(\) \? heldOf : \(entry\) => entry\.known\.departures\.departures;/);
  // (and what has left of them is noticed as of the answer's own, also where the rows show the time of day)
  assert.match(app, /const held = \[\.\.\.departuresShown\(data, lost\), \.\.\.\(state\.board === null \? \[\] : \[\.\.\.boardStopData\.values\(\)\]\.flatMap\(\(stop\) => \(stop\?\.departures \? departuresShown\(stop\.departures, lost\) : \[\]\)\)\)\];/);
  assert.match(app, /: heldDepartures\(data, at, held, data\.departures\?\.length \|\| Infinity\)\.departures;/);
  assert.match(app, /if \(type === 'station'\) return heldDepartures\(data, at, true\)\.departures\.length > 0;/);
});

// A page that starts from the service worker's cache is of the version kept
// there: it knows that version as the page was sent with it, not by the
// server's first answer, which may come from a newer one (#363).
test('the page knows the version of its files as it was sent, and compares it with the server\'s', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /let runningVersion = document\.querySelector\('meta\[name="netnou-page-version"\]'\)\?\.content \?\? null;/);
  assert.match(app, /const versionOf = \(about\) => about\.pageVersion \?\? null;/);
  // (and tells the service worker, at the start and when another one takes the page over: sw.js takes its files from that version, and
  // keeps the texts of the language it says)
  assert.match(app, /const sayVersion = \(\) => navigator\.serviceWorker\.controller\?\.postMessage\(\{ pageVersion: runningVersion, language \}\);\s*if \(navigator\.serviceWorker\) \{\s*sayVersion\(\);\s*navigator\.serviceWorker\.addEventListener\('controllerchange', sayVersion\);/);
});

// The page is sent in the language its browser asks for, and says so (Vary). A
// start without a connection takes the one that was kept, whatever the browser
// asks for by then: a cache that held that against it would have no page at all.
test('the service worker finds the page it kept, whatever is asked for besides', () => {
  const sw = withoutComments(read('sw.js'));
  assert.match(sw, /caches\.match\(PAGE, \{ cacheName: CACHE, ignoreSearch: true, ignoreVary: true \}\)/);
  assert.match(sw, /caches\.match\(request, \{ cacheName: `\$\{CACHE_PREFIX\}\$\{version\}`, ignoreSearch: true, ignoreVary: true \}\)/);
});

// An installed app starts from the shell alone: a script in it that imports
// one that is not would leave the page blank without a connection.
test('what the scripts of the page import is precached with them', () => {
  for (const file of shell.filter((name) => name.endsWith('.js') || name.endsWith('.mjs'))) {
    const folder = file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : '';
    for (const [, target] of withoutComments(read(file)).matchAll(/\b(?:from\s*|import\()['"]\.\/([^'"]+)['"]/g)) {
      assert.ok(shell.includes(folder + target), `${file} imports ${folder}${target}, which is not in SHELL of sw.js`);
    }
  }
});

// The server names the scripts of the page in its head, so that a browser
// fetches them all at once (PAGE_MODULES in server/lib/page.js). One that is
// missing there is fetched late, and one too many for nothing.
test('the scripts the page starts with are the ones the server names', () => {
  const found = new Set(['app.js']);
  for (const file of found) {
    const folder = file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : '';
    for (const [, target] of withoutComments(read(file)).matchAll(/\bfrom\s*['"]\.\/([^'"]+)['"]/g)) found.add(folder + target);
  }
  assert.deepEqual([...found].sort(), PAGE_MODULES.toSorted());
});

test('a language is a file in locales/ and an entry in LANGUAGES; of them, the shell of the service worker has English', () => {
  const files = fs.readdirSync(new URL('locales/', publicDir)).map((name) => name.replace(/\.js$/, ''));
  const precached = shell.filter((file) => file.startsWith('locales/'));
  assert.deepEqual(files.sort(), codes.toSorted(), 'the files in public/locales and LANGUAGES in i18n.js differ');
  // (the others it keeps as a browser uses them: sw.js, LANGUAGE_FILE)
  assert.deepEqual(precached, ['locales/en.js'], 'SHELL in sw.js has the texts of English, which fill any gaps, and no other language');
  assert.ok(codes.includes('en'), 'English is the fallback');
  for (const [code, name] of LANGUAGES) {
    // pickLanguage compares with the primary subtag of the browser's languages
    assert.match(code, /^[a-z]{2,3}$/, `${code}: a language code without region`);
    assert.ok(name.trim(), `${code}: the name of the language`);
  }
});

test('every README names the languages of all of them at its top, its own as text and the others as links', () => {
  // (English first, the main one; then the others of READMES, each in its own name as LANGUAGES has it)
  const readmes = [['en', 'README.md'], ...READMES.map((code) => [code, `README.${code}.md`])];
  const nameOf = (code) => LANGUAGES.find(([language]) => language === code)?.[1];
  for (const [code, file] of readmes) {
    assert.ok(nameOf(code), `${code} is not a language of the page`);
    const row = readmes.map(([other, otherFile]) => (other === code ? nameOf(other) : `<a href="${otherFile}">${nameOf(other)}</a>`)).join(' • ');
    const text = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.ok(text.split('\n').some((line) => line.trim() === row), `${file} does not name the languages as: ${row}`);
  }
});

test('every picture the READMEs show is a file of the repository', () => {
  for (const file of ['README.md', ...READMES.map((code) => `README.${code}.md`)]) {
    const text = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    const pictures = [...text.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)|<img\s[^>]*src="([^"]+)"/g)].map(([, markdown, html]) => markdown ?? html);
    assert.ok(pictures.length > 0, `${file} shows no pictures`);
    for (const picture of pictures.filter((src) => !/^https?:/.test(src))) assert.ok(fs.existsSync(new URL(`../${picture}`, import.meta.url)), `${file} shows ${picture}, which is not there`);
  }
});

test('every language has the texts of English, with the same placeholders and its own plural forms', async () => {
  for (const code of codes) {
    const messages = (await import(new URL(`locales/${code}.js`, publicDir))).default;
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(en).sort(), `${code}: not the keys of en.js`);
    const forms = new Intl.PluralRules(code).resolvedOptions().pluralCategories.toSorted();
    for (const [key, reference] of Object.entries(en)) {
      const message = messages[key];
      if (typeof reference === 'string') {
        assert.equal(typeof message, 'string', `${code}: ${key} is a text in en.js`);
        assert.ok(message.trim(), `${code}: ${key} is empty`);
        assert.deepEqual(placeholders(message), placeholders(reference), `${code}: placeholders of ${key}`);
        continue;
      }
      assert.equal(typeof message, 'object', `${code}: ${key} has plural forms in en.js`);
      // (and beside them, texts of numbers of their own: "twice an hour", #289)
      assert.deepEqual(Object.keys(message).filter((form) => !/^\d+$/.test(form)).sort(), forms, `${code}: plural forms of ${key}`);
      // A form may leave a placeholder out ("one vehicle"), 'other' has them all.
      const known = placeholders(reference.other);
      assert.deepEqual(placeholders(message.other), known, `${code}: placeholders of ${key}`);
      for (const [form, text] of Object.entries(message)) {
        assert.ok(typeof text === 'string' && text.trim(), `${code}: ${key}.${form} is empty`);
        assert.deepEqual(placeholders(text).filter((name) => !known.includes(name)), [], `${code}: placeholders of ${key}.${form}`);
      }
    }
  }
});

const localeSource = (code) => fs.readFileSync(new URL(`locales/${code}.js`, publicDir), 'utf8');

// Chrome has these languages' texts but no formats of them: Intl there would
// write their times, days and lists in another language. Node has them all,
// so what their files bring is held against it here.
const WITHOUT_FORMATS = ['be', 'bs', 'ga', 'ha', 'is', 'ku', 'mk', 'mt', 'sq'].filter((code) => LANGUAGES.some(([own]) => own === code));

test('a language a browser has no formats for brings them in its file, and they say what Intl says', async () => {
  const timeZone = 'Europe/Berlin';
  const moments = [
    ...Array.from({ length: 48 }, (_, half) => Date.UTC(2026, 2, 28, 12, half * 30)), // (over the change to summer time)
    ...Array.from({ length: 12 }, (_, month) => [1, 9, 23, 28].map((day) => Date.UTC(2026, month, day, 11, 7))).flat(),
  ];
  for (const code of WITHOUT_FORMATS) {
    const { formats } = await import(new URL(`locales/${code}.js`, publicDir));
    assert.ok(formats, `${code}: run tools/build-locale-formats.mjs`);
    const own = formatsFrom(formats, timeZone);
    const intl = {
      time: new Intl.DateTimeFormat(code, { timeStyle: 'short', timeZone }),
      hour: new Intl.DateTimeFormat(code, { hour: 'numeric', timeZone }),
      weekday: new Intl.DateTimeFormat(code, { weekday: 'short', timeZone }),
      fullWeekday: new Intl.DateTimeFormat(code, { weekday: 'long', timeZone }),
      date: new Intl.DateTimeFormat(code, { day: 'numeric', month: 'long', timeZone }),
      month: new Intl.DateTimeFormat(code, { month: 'short', timeZone }),
      monthYear: new Intl.DateTimeFormat(code, { month: 'long', year: 'numeric', timeZone }),
      monthName: new Intl.DateTimeFormat(code, { month: 'long', timeZone }),
    };
    for (const [kind, format] of Object.entries(intl)) for (const ms of moments) assert.equal(own[kind].format(ms), format.format(ms), `${code} ${kind} ${new Date(ms).toISOString()}`);
    const number = new Intl.NumberFormat(code);
    for (const value of [0, 7, 999, 1000, 1234, 9999, 10000, 12345.5, 1234567, 0.125, -5]) assert.equal(own.number.format(value), number.format(value), `${code} ${value}`);
    const list = new Intl.ListFormat(code, { type: 'conjunction' });
    for (const words of [['A'], ['A', 'B'], ['A', 'B', 'C'], ['A', 'B', 'C', 'D']]) assert.equal(own.list.format(words), list.format(words), `${code} ${words}`);
    const names = new Intl.DisplayNames([code], { type: 'language', fallback: 'none' });
    for (const [other] of LANGUAGES) assert.equal(formats.names[other], names.of(other), `${code}: the name of ${other}; run tools/build-locale-formats.mjs`);
  }
});

// How far away the nearest stop is where none can be walked to: as the
// browser writes kilometres in the language, so that no text says it.
test('a distance beyond a walk is in kilometres as the language writes them, with one decimal below 10', async () => {
  const plain = (text) => text.replace(/[\u00a0\u202f]/g, ' ');
  try {
    await loadLanguage('de', ['de']);
    assert.deepEqual([1834, 1000, 9960, 12_400].map((metres) => plain(formatKm(metres))), ['1,8 km', '1 km', '10 km', '12 km']);
    await loadLanguage('en', ['en-GB']);
    assert.equal(plain(formatKm(1834)), '1.8 km');
    await loadLanguage('ru', ['ru']);
    assert.equal(plain(formatKm(1834)), '1,8 км');
    // (the digits of the page)
    await loadLanguage('bn', ['bn']);
    assert.match(plain(formatKm(1834)), /^1\.8 /);
  } finally {
    await loadLanguage('en', ['en'], null, null);
  }
});

test('where the browser lacks a language, the page writes its times and names from the language\'s file', async () => {
  const { supportedLocalesOf: times } = Intl.DateTimeFormat;
  const { supportedLocalesOf: names } = Intl.DisplayNames;
  const lacking = (tags) => [tags].flat().filter((tag) => !tag.startsWith('is'));
  Intl.DateTimeFormat.supportedLocalesOf = lacking;
  Intl.DisplayNames.supportedLocalesOf = lacking;
  try {
    assert.equal(nameIn('de', 'is'), null, 'not before its file is there');
    await loadLanguage('is', ['is-IS'], null, null);
    setTimeZone('Europe/Berlin');
    assert.equal(formatTime(Date.UTC(2026, 10, 23, 12, 36) / 1000), '13:36');
    assert.equal(formatNumber(12345.5), '12.345,5');
    assert.equal(formatDayNear(Date.UTC(2026, 10, 25, 12) / 1000, Date.UTC(2026, 10, 23, 12) / 1000), 'mið. 25. nóvember');
    assert.equal(formatKm(1834), '1,8 km');
    assert.equal(nameIn('de', 'is'), 'þýska');
    assert.equal(secondName('de', 'Deutsch', 'is'), 'Þýska');
    assert.ok(languageFound('de', 'Deutsch', 'þýsk', { page: 'is' }));
  } finally {
    Intl.DateTimeFormat.supportedLocalesOf = times;
    Intl.DisplayNames.supportedLocalesOf = names;
    await loadLanguage('en', ['en'], null, null);
  }
});

test('where the browser says it has a language and has only formats of none, they come from the language\'s file as well', async () => {
  // (as Chrome with Bosnian: months as "M01", numbers as in English, and no names of languages)
  const { DateTimeFormat, DisplayNames, NumberFormat } = Intl;
  const bosnian = (tags) => [tags].flat()[0]?.startsWith('bs');
  Intl.DateTimeFormat = class extends DateTimeFormat {
    #bare;
    constructor(tags, options) { super(tags, options); this.#bare = bosnian(tags) && Boolean(options?.month); }
    get format() { return (time) => (this.#bare ? `M${String(new Date(time).getUTCMonth() + 1).padStart(2, '0')}` : super.format(time)); }
  };
  Intl.DisplayNames = class extends DisplayNames {
    #bare;
    constructor(tags, options) { super(tags, options); this.#bare = bosnian(tags); }
    of(code) { return this.#bare ? undefined : super.of(code); }
  };
  Intl.NumberFormat = class extends NumberFormat { constructor(tags, options) { super(bosnian(tags) ? 'en' : tags, options); } };
  try {
    await loadLanguage('bs', ['bs-BA'], null, null);
    setTimeZone('Europe/Berlin');
    const january = Date.UTC(2027, 0, 25, 16, 5) / 1000;
    assert.deepEqual([formatDayAhead(january, january - 20 * 86400), formatTime(january), formatNumber(12345.5), formatKm(1834)], ['25. januar', '17:05', '12.345,5', '1,8 km']);
    assert.equal(nameIn('de', 'bs'), 'njemački');
  } finally {
    Object.assign(Intl, { DateTimeFormat, DisplayNames, NumberFormat });
    await loadLanguage('en', ['en'], null, null);
  }
});

test('right to left, each item of a list is isolated, and titles and previews carry no direction marks', () => {
  assert.deepEqual(isolatedEach(['A', 'B'], 'de'), ['A', 'B']);
  assert.deepEqual(isolatedEach(['Fürth', 'Erlangen'], 'ar'), ['\u2068Fürth\u2069', '\u2068Erlangen\u2069']);
  assert.equal(withoutIsolates('\u2067\u2068Fürth\u2069، \u2068Erlangen\u2069\u2069'), 'Fürth، Erlangen');
  // (what leaves the page: plain marks only, a Latin value closed so that its full stop stays, a comma not joining two)
  assert.equal(withPlainMarks('\u2068Bauernfeindstr.\u2069 مباشر'), '\u200f\u200eBauernfeindstr.\u200e\u200f مباشر');
  assert.equal(withPlainMarks('\u2068U1\u2069، \u2068U2\u2069'), '\u200f\u200eU1\u200e\u200f، \u200eU2\u200e\u200f');
  assert.equal(withPlainMarks('\u2068العربية\u2069'), '\u200f\u200fالعربية\u200f');
  assert.equal(withPlainMarks('Nürnberg Hbf.'), 'Nürnberg Hbf.');
  // (a list by its parts: Hebrew's "and" takes the hyphen before Latin letters only)
  const hebrew = new Intl.ListFormat('he', { type: 'conjunction' });
  assert.equal(withoutIsolates(listedIn(hebrew, ['חיפה', 'תל אביב'], 'he')), hebrew.format(['חיפה', 'תל אביב']));
  assert.equal(listedIn(hebrew, ['A', 'B'], 'de'), hebrew.format(['A', 'B']));
  // (a line's hours in the texts have no clock of their own: an isolated hour beside ":00" read "00:6")
  for (const code of ['ar', 'he', 'ur', 'fa']) assert.ok(!localeSource(code).includes('{from}:00'), code);
});

test('the button that goes back to now is called by what it shows, and the time of a list stands in its sentence once, in every language (#470)', async () => {
  for (const [code] of LANGUAGES) {
    const { default: texts } = await import(new URL(`locales/${code}.js`, publicDir));
    const low = (key) => texts[key].toLocaleLowerCase(code);
    // (WCAG 2.5.3: who speaks to the page says what they see)
    assert.ok(low('leave.now').includes(low('leave.toNow')), `${code}: ${texts['leave.now']} / ${texts['leave.toNow']}`);
    // (a value first in a sentence would be a small letter there, "tomorrow", in a script that has capitals)
    assert.ok(!/^\{day\}/.test(texts['leave.dayAt']) || low('leave.when') === texts['leave.when'].toLocaleUpperCase(code), `${code}: ${texts['leave.dayAt']}`);
  }
});

test('every key in use has a text and every text is in use', () => {
  const used = new Set();
  const scripts = fs.readdirSync(publicDir).filter((name) => name.endsWith('.js'));
  for (const name of scripts) {
    const code = withoutComments(read(name));
    for (const [, key] of code.matchAll(/\bt\(\s*'([^']+)'/g)) used.add(key);
    for (const [, prefix] of code.matchAll(/\bt\(\s*`([^`$]*)\$\{/g)) assert.ok(DYNAMIC_KEYS.includes(prefix), `${name}: keys starting with ${prefix} are not in DYNAMIC_KEYS of this test`);
  }
  // (and those the server writes into the page at the address of a stop or a line, #37)
  for (const name of ['index.js', 'lib/addresses.js']) {
    for (const [, key] of withoutComments(fs.readFileSync(new URL(`../server/${name}`, import.meta.url), 'utf8')).matchAll(/\bt\(\s*'([^']+)'/g)) used.add(key);
  }
  // In app.js and panel.js the key of every text can be read off the call.
  for (const name of ['app.js', 'panel.js']) {
    for (const [call] of withoutComments(read(name)).matchAll(/\bt\([^)]{0,30}/g)) assert.match(call, /^t\(\s*['`]/, `${name}: ${call}… – a key this test cannot read`);
  }
  for (const [, key] of read('index.html').matchAll(/\sdata-i18n(?:-[a-z-]+)?="([^"]*)"/g)) used.add(key);

  for (const key of used) assert.ok(key in en, `${key} is used but has no text in locales/en.js`);
  for (const key of Object.keys(en)) assert.ok(used.has(key) || DYNAMIC_KEYS.some((prefix) => key.startsWith(prefix)), `${key} in locales/en.js is not used`);
});

test('a change of the minutes is a new question at once: an answer asked with the minutes before is not shown, nor its start kept (#428)', () => {
  const app = withoutComments(read('app.js'));
  // (the minutes only where the list is from an arrival; the walking pace also after the cross, where the stops close by stay, #430)
  assert.match(app, /saveSetting\('change', change\);\s*if \(state\.selection\?\.arrival \|\| ofJourney\(state\.selection\)\) askAfresh\(\);/);
  assert.match(app, /saveSetting\('pace', pace\);\s*if \(state\.selection\?\.arrival \|\| state\.selection\?\.near \|\| ofJourney\(state\.selection\)\) askAfresh\(\);/);
  const body = app.slice(app.indexOf('function askAfresh() {'), app.indexOf('askTimer = setTimeout('));
  // (+ tapped twice, more than ASK_MS apart: the answer for the first may come after the second, and would put back the start it cleared)
  assert.match(body, /if \(selection\.left\) return;\s*selection\.turn = \(selection\.turn \?\? 0\) \+ 1;/);
  assert.match(body, /delete selection\.arrival\.since;/);
  // (nor are the departures after those listed kept, which have the walks at the pace before)
  assert.match(body, /delete selection\.laterAt;/);
  assert.match(app, /if \(state\.selection !== selection \|\| selection\.turn !== turn\) return;/);
});

test('the minutes to change are a spin button in the sheet for connections after the kinds of transport, its − and + out of the Tab order (#428, #457)', () => {
  const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
  const at = html.indexOf('<span id="change-label"');
  assert.ok(html.indexOf('<dialog class="dialog" id="travel"') < html.indexOf('id="travel-modes"') && html.indexOf('id="travel-modes"') < at && at < html.indexOf('id="pace-label"'), 'in the sheet, after the kinds of transport, before the pace');
  const row = html.slice(at, html.indexOf('</div>', html.indexOf('<div class="segmented stepper">', at)));
  assert.match(row, /<button type="button" id="change-less" tabindex="-1" aria-label="1 minute less" data-i18n-aria-label="change\.less">−<\/button>/);
  assert.match(row, /<input type="text" id="change" inputmode="numeric" autocomplete="off" role="spinbutton" aria-valuemin="1" aria-valuemax="60" aria-labelledby="change-label">/);
  assert.match(row, /<button type="button" id="change-more" tabindex="-1" aria-label="1 minute more" data-i18n-aria-label="change\.more">\+<\/button>/);
  const app = withoutComments(read('app.js'));
  // (kept in the browser, and read back as a figure from 1 to 60 whatever was kept; 3 only where nothing was, #430)
  assert.match(app, /change: readChange\(loadSetting\('change', CHANGE_DEFAULT\)\) \?\? CHANGE_DEFAULT,/);
  assert.match(app, /if \(!changed\) return;\s*saveSetting\('change', change\);/);
  // (what the field says to a screen reader, and − and + at the ends, which keep the focus where it is)
  assert.match(app, /changeField\.setAttribute\('aria-valuetext', t\('change\.said', \{ count: change \}\)\);/);
  assert.match(app, /changeLess\.setAttribute\('aria-disabled', String\(change <= CHANGE_MIN\)\);/);
  // a figure typed counts on Enter, when the field is left and when the sheet closes: the digit pad of an iPhone has no Enter
  assert.match(app, /changeField\.addEventListener\('change', takeChange\);/);
  assert.match(app, /if \(event\.key === 'Enter'\) \{\s*takeChange\(\);/);
  assert.match(app, /travelDialog\.addEventListener\('close', \(\) => \{\s*takeChange\(\);/);
  const css = read('style.css');
  assert.match(css, /\.bubble \{[^}]*\swidth: 248px;/);
  assert.match(css, /\.segmented\.stepper \{ display: grid; grid-template-columns: 56px 1fr 56px;/);
  // (the field's ring over the borders of − and +, and the room of a finger)
  assert.match(css, /\.stepper \.field:has\(input:focus-visible\)[^{]*\{ z-index: 1; outline: 2px solid var\(--accent\);/);
  assert.match(css, /\.stepper \.field::after \{ left: 0; right: 0; top: calc\(50% - 22px\); height: 44px; \}/);
  // (a phone enlarges the page for a field with letters under 16 px)
  assert.match(css, /\.stepper input \{[^}]*font-size: 16px;/);
});

test('the documentation names everything the page keeps in the browser, and how many settings that is', () => {
  const kept = [...withoutComments(read('app.js')).matchAll(/saveSetting\('(\w+)'/g)].map((match) => match[1]);
  const doc = fs.readFileSync(new URL('../docs/deployment.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  for (const key of kept) assert.ok(doc.includes(`\`netnou.${key}\``), `netnou.${key} is not in docs/deployment.md`);
  const [, number, list] = /The page stores (\w+) settings in the browser's `localStorage` \(([^)]*)\)/.exec(doc);
  assert.equal(list.split(',').length, ['eight', 'nine', 'ten', 'eleven', 'twelve'].indexOf(number) + 8, `${number}: ${list}`);
});

test('where a stop alone is searched for, for a board, the field says so, and its own words again after (#430)', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /function startSearchMode\(adding, text\) \{\s*state\.adding = adding;[\s\S]*?labelSearch\(t\('search\.stop'\)\);/);
  assert.match(app, /function endAdding\(\) \{[\s\S]*?labelSearch\(t\('search\.label'\)\);[\s\S]*?return adding;/);
  assert.match(app, /const labelSearch = \(text\) => \{\s*searchField\.placeholder = text;\s*searchField\.setAttribute\('aria-label', text\);/);
});

// The question where to go is asked in the details of the stop one starts
// from, where its button was, and no longer in the search of the header card,
// on a wide screen at the other side of the page (#445).
test('"Where to?" has a field of its own in the details, whose search is asked for stops alone, without the one it starts from (#445)', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /panelHead\.after\(node\);/);
  assert.match(app, /goalSearch = searchIn\(field, results, note\);/);
  assert.match(app, /question\.title\.textContent = end === 'start' \? t\('start\.title', \{ stop: other\.name \}\) : t\('where\.title'\);/);
  // (the field says what it is for, with the stop it starts from for a screen reader, whose combobox it is)
  assert.match(app, /type: 'search', id: 'where-field', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'where-results', 'aria-autocomplete': 'list',/);
  assert.match(app, /placeholder: t\('search\.stop'\),\s*\}\);/);
  assert.match(app, /field\.setAttribute\('aria-label', end === 'start' \? question\.title\.textContent : t\('where\.mode', \{ stop: other\.name \}\)\);/);
  // (nothing for being near the map, nothing near it suggested, not the stop itself; those around it can be gone to)
  assert.match(app, /const \{ name, lat, lon \} = \(search === goalSearch && state\.asking\?\.other\) \|\| \{\};\s*const from = name === undefined \? null : \{ name, lat, lon \};/);
  // (one to start from: those near where the visitor is, or what the map shows, first)
  assert.match(app, /near: from && state\.asking\.end === 'goal' \? null : near,/);
  assert.match(app, /const limits = from \|\| state\.adding \? \{ towns: 0, lines: 0, stops: SEARCH_LIMIT \} : /);
  assert.doesNotMatch(app, /adding\??\.where|AROUND_START_M/);
  // one thread searches for both fields: an answer is for the one that asked it last
  assert.match(app, /const search = \[cardSearch, goalSearch\]\.find\(\(each\) => each\?\.turn === of\);\s*if \(!search\) return;/);
  assert.match(app, /goalSearch\.turn = 0;/);
});

test('"Where to?" is a step of its own that Back ends alone, and that the list of connections takes the place of (#430)', () => {
  const app = withoutComments(read('app.js'));
  // (at the foot of a stop's details, not on a board, nor where the page is a display)
  assert.match(app, /const band = state\.display \? \[\] : \[toDom\(whereBand\(drawn, board\.name\)\)\];/);
  assert.match(app, /function openWhere\(end, other, more = \{\}\) \{\s*history\.pushState\(\{ \.\.\.\(history\.state \?\? \{\}\), where: \{ end \} \}, '', location\.href\);\s*showQuestion\(end, other, more\);/);
  // Back in it: the question goes, and the details are there as they are, as Forward brings it again over them; the page's own
  // step back does no more than what waits for it
  assert.match(app, /addEventListener\('popstate', \(\) => \{\s*if \(stepBack\) \{\s*const after = stepBack;\s*stepBack = null;\s*after\(\);\s*return;\s*\}\s*const \{ asking \} = state;\s*const asked = Boolean\(asking\);[\s\S]*?hideQuestion\(\);\s*if \(shownAtStep\(\) && asked !== Boolean\(history\.state\?\.where\)\) \{\s*writeWhen\(state\.selection\);\s*if \(!asked\) askAgain\(\);/);
  // (only where the details open are what the step names, and still answer: not the stop's board, other lines of it, a list from
  // another arrival, nor details Forward has left)
  assert.match(app, /return Boolean\(selection\?\.data\) && !selection\.left && selection\.path === here\(\)\s*&& readBoard\(location\.search\) === state\.board && \(new URLSearchParams\(location\.search\)\.get\('lines'\) \?\? ''\) === choiceValue\(state\.lines\)\s*&& arrival\?\.trip === selection\.arrival\?\.trip && arrival\?\.call === selection\.arrival\?\.call && Boolean\(mine\) === Boolean\(selection\.mine\)\s*&& \(selection\.type !== 'journeys' \|\| sameWhen\(selection\)\);/);
  // its way back and Escape take its step with it, and the keyboard gets back to the button
  assert.match(app, /function cancelQuestion\(keyboard\) \{\s*const \{ asking \} = state;\s*hideQuestion\(\);\s*goStepBack\(\);\s*if \(keyboard\) focusWhere\(asking\);\s*\}/);
  assert.match(app, /\} else if \(state\.asking\) \{\s*cancelQuestion\(true\);\s*\} else if \(state\.selection\) \{/);
  // the list takes its place, as it takes that of a list without a connection it was asked in
  // (that one's own step, not of one that has not loaded and has none: the stop it was opened from keeps its own)
  assert.match(app, /const held = !list \|\| Boolean\(list\.loaded\) \|\| stepHeld;\s*const go = \(\) => \{\s*stepHeld = held;\s*select\('journeys', null, \{ \.\.\.ends, when: list\?\.when, from \}\);\s*\};\s*hideQuestion\(\);\s*if \(list\) goStepBack\(go\);\s*else go\(\);/);
  // (the same list again: the step that was held for it is the one it is at, and what is opened from it gets one of its own)
  assert.match(app, /if \(path === here\(\)[^{]*\) \{\s*stepHeld = false;\s*return;\s*\}/);
});

test('what is opened over "Where to?" or closed with it leaves its step, and Back brings the question again with what was typed (#445)', () => {
  const app = withoutComments(read('app.js'));
  // (in the step of the history, which stays in the browser)
  assert.match(app, /if \(keep && history\.state\?\.where && !stepBack\) history\.replaceState\(\{ \.\.\.history\.state, where: \{ end: asking\.end, typed: field\.value \} \}, '', location\.href\);/);
  assert.match(app, /function select\(type, id, more = \{\}\) \{[\s\S]{0,500}?hideQuestion\(true\);/);
  assert.match(app, /function askAgain\(\) \{\s*const step = history\.state\?\.where;[\s\S]*?if \(!step \|\| state\.asking \|\| stepBack \|\| stepHeld \|\|[^)]*selection\.path !== here\(\)\) return;/);
  // (the keyboard only from the map or the details, not from what is typed elsewhere meanwhile)
  assert.match(app, /const idle = \[document\.body, map\.getCanvas\(\)\]\.includes\(document\.activeElement\) \|\| panel\.contains\(document\.activeElement\);\s*if \(other\) showQuestion\(end, other, \{ typed: step\.typed \?\? '', focus: idle && matchMedia\('\(hover: hover\) and \(pointer: fine\)'\)\.matches \}\);/);
  // (for the end it was asked for; a step kept by an earlier version of the page says none: where to)
  assert.match(app, /const end = step\.end \?\? 'goal';/);
  assert.match(app, /askAgain\(\);\s*\}/);
  // (with the first answer of the details, whose address is known by then, not only with their next)
  assert.match(app, /selection\.path \?\?= here\(\);\s*writeWhen\(selection\);\s*showSelection\(first\);/);
  // (and what was typed stays too where a favourite on the map is gone, or the stop has another id in a new timetable)
  assert.match(app, /function addressGone\(path, stop = path\) \{\s*hideQuestion\(true\);/);
  assert.match(app, /if \(res\.status === 404\) \{\s*hideQuestion\(true\);[^}]*state\.selection = null;\s*openAddress\(\);/);
});

test('while "Where to?" is asked the details lie under it, not to be reached, and the search of the card and the map stay what they are (#445)', () => {
  const app = withoutComments(read('app.js'));
  const css = withoutComments(read('style.css'));
  assert.match(app, /panelHead\.inert = panelBody\.inert = true;/);
  assert.match(app, /panelHead\.inert = panelBody\.inert = false;/);
  assert.match(css, /\.where \{ position: absolute; z-index: 1; inset: 0; [^}]*background: var\(--bg\); \}/);
  // (a sign of a row that is visible in itself would show through: each of the two is a layer of its own)
  assert.match(css, /\.panel\.asking :is\(#panel-head, #panel-body\) \{ isolation: isolate; \}/);
  // (the stop one asks from, tapped on the map or chosen in the search: its departures, which are there under the question)
  assert.match(app, /function backToAsked\(stop\) \{\s*const \{ type, data \} = state\.selection \?\? \{\};\s*if \(!state\.asking \|\| type !== 'station' \|\| !\(stop\.id \? stop\.id === data\.id : sameStop\(stop, data\)\)\) return false;\s*cancelQuestion\(false\);\s*return true;/);
  assert.match(app, /if \(backToAsked\(hit\.station\)\) return true;/);
  assert.match(app, /if \(backToAsked\(stop\)\) return;\s*select\('station', null, \{ at: stop \}\);/);
  // (where the list of stops cannot be loaded, there is none to count)
  assert.match(app, /if \(search === goalSearch\) sayFound\(!failed && typed \? stops\.length : 0\);/);
});

test('the result the arrow keys have reached is seen in a system\'s own colours as well, for the card\'s search and "Where to?" (#445)', () => {
  assert.match(withoutComments(read('style.css')), /@media \(forced-colors: active\) \{\s*\.search-results li\[aria-selected="true"\] \{ outline: 2px solid Highlight; outline-offset: -2px; \}\s*\}/);
});

test('on a phone the sheet goes up as far as it can while "Where to?" is asked, and back to where it was after (#445)', () => {
  const app = withoutComments(read('app.js'));
  const css = withoutComments(read('style.css'));
  assert.match(app, /state\.asking = \{ end, other, by, sheet: panel\.classList\.contains\('sized'\) \? panel\.offsetHeight : null, /);
  // (no longer at its highest from then on, also for the card, which may shrink meanwhile as its search shuts)
  assert.match(app, /if \(asking\.sheet === null\) \{\s*sheetAtTop = false;\s*restNatural\(false\);\s*\} else restSheet\(Math\.min\(asking\.sheet, sheetHeights\(\)\[2\]\)\);/);
  // (the last row above the bar a phone has at its foot)
  assert.match(css, /\.where \{ top: 20px; bottom: var\(--safe-bottom\); \}/);
  assert.match(app, /field\.addEventListener\('focus', \(\) => \{\s*raiseSheet\(\);/);
  // pulled down, the keyboard goes: a tap on the field brings both again
  assert.match(app, /panel\.classList\.add\('dragging'\);\s*if \(state\.asking && question\.node\.contains\(document\.activeElement\)\) document\.activeElement\.blur\(\);/);
  // a screen as low as a small phone on its side: over the header card, with what is above the field in one line
  assert.match(app, /const lowSheet = matchMedia\('\(max-width: 720px\) and \(max-height: 500px\)'\);/);
  assert.match(app, /if \(state\.asking && lowSheet\.matches\) return viewSize\.y - 8;/);
  assert.match(css, /@media \(max-height: 500px\) \{ \.panel\.asking \{ z-index: 1002; \} \}/);
  assert.match(css, /@media \(max-height: 600px\) \{\s*\.where > \.panel-head \{ display: grid; /);
  // (the two texts of that line, of two sizes, on one baseline, as high as the way back beside them)
  assert.match(css, /\.where > \.panel-head :is\(h1, \.sub\) \{ align-self: baseline; line-height: 28px; \}/);
  // the last of what was found can be scrolled to above the keyboard, and a tap beside the details only shuts that
  assert.match(app, /question\.body\.style\.paddingBottom = question\.body\.style\.scrollPaddingBottom = covered \? /);
  assert.match(app, /if \(goalKeyboard && event\.pointerType !== 'mouse' && document\.activeElement === goalSearch\.field && !panel\.contains\(event\.target\)\) swallowClick\(\);/);
  // (16 px in the field, for Safari, which would zoom in to a smaller one, and rows of 44 px)
  assert.match(css, /\.where \.search input \{ height: 44px; font-size: 16px; \}/);
});

// "To this stop" (#430): the other of the two buttons at the foot of a stop's details asks where from, and with the
// visitor's position known goes on by itself.
test('"To this stop" starts where the visitor is, once they said so, and says why where it cannot (#430)', () => {
  const app = withoutComments(read('app.js'));
  // (which of the two, by the button; for the keyboard two of their own right after the head)
  assert.match(app, /else if \(event\.target\.closest\('\[data-focus\^="whence"\]'\)\) openWhence\(by\);\s*else if \(event\.target\.closest\('\[data-focus\^="where"\]'\)\) openWhere\('goal', startOf\(state\.selection\.data\), \{ by \}\);/);
  assert.match(app, /const keys = state\.display \? \[\] : whereKeys\(drawn, board\.name\)\.map\(\(node\) => toDom\(node\)\);/);
  // the position is known: the list at once; else, or where that takes a moment longer, the question, which goes on by itself
  assert.match(app, /const found = await Promise\.race\(\[startNear\(goal\), new Promise\(\(done\) => setTimeout\(done, WHENCE_MS\)\)\]\);\s*if \(state\.moves !== moves \|\| state\.asking \|\| stepBack \|\| !state\.selection\?\.data\) return;\s*if \(found\?\.start\) \{\s*select\('journeys', null, \{ start: found\.start, goal, mine: found\.mine, from: sheetName\(\) \}\);\s*return;/);
  assert.match(app, /openWhere\('start', goal, \{ by, wants: watch !== null \}\);/);
  // the stops around it are looked for in the thread of the search, with the list it has: the position goes to no server
  assert.match(app, /finder\.postMessage\(\{ of, around: \{ lat, lon \}, except: \{ name: except\.name, lat: except\.lat, lon: except\.lon \}, /);
  assert.match(app, /if \(data\.of !== undefined\) \{\s*finderHasList = !data\.failed;\s*nearAsked\.get\(data\.of\)\?\.\(data\.failed \? null : data\.stops\);\s*nearAsked\.delete\(data\.of\);\s*return;\s*\}/);
  assert.match(app, /for \(const done of nearAsked\.values\(\)\) done\(null\);\s*nearAsked\.clear\(\);/);
  // what is typed meanwhile ends the waiting: nobody is taken away from it
  assert.match(app, /if \(asking\.wants\) Object\.assign\(asking, \{ wants: false, own: 'offer' \}\);/);
  // refused, failed or outside the area: said below the row, not in the note of the map as well
  assert.match(app, /if \(!asking\?\.wants\) return false;\s*Object\.assign\(asking, \{ wants: false, own: 'refused', said: text \}\);/);
  // the start changed for a stop is that stop; the destination changed, the start stays where the visitor is
  assert.match(app, /const ends = end === 'start' \? \{ start: stop, goal: other, mine \} : \{ start: other, goal: stop, mine: list\?\.mine \?\? false \};/);
  // (kept as how far that stop was then, for as long as the list is from there, #449)
  assert.match(app, /chooseEnd\(found\.start, found\.mine\);/);
  // swapped, it starts at a stop, in the same step
  assert.match(app, /stepHeld \|\|= Boolean\(loaded\);\s*select\('journeys', null, \{ start: goal, goal: start, when, from \}\);/);
});

test('connections from where the visitor is are reckoned in the page, and said to be from there only while they are (#430)', () => {
  const app = withoutComments(read('app.js'));
  // (the server is asked from the stop next to them, and neither the address nor what is stored has that it is from there; the
  // step of the history has, for Back and a reload)
  assert.match(app, /if \(type === 'journeys'\) return `api\/journeys\?\$\{new URLSearchParams\(\{ from: placeAsked\(start\), to: placeAsked\(goal\), \.\.\.setNow\(\), /);
  assert.doesNotMatch(/function storable\([\s\S]*?\n\}/.exec(app)[0], /mine|place/);
  assert.match(app, /if \(here\(\) === data\.path && \(mine \|\| false\) !== \(selection\.mine \|\| false\)\) history\.replaceState\(selection\.mine \? \{ \.\.\.step, mine: selection\.mine \} : step, '', location\.href\);/);
  assert.match(app, /back\.selection\.mine = history\.state\?\.mine;/);
  assert.equal(app.match(/mine: history\.state\?\.mine/g).length, 2);
  // as they show, and as the map draws them, from there; an open one whose ride has left from where they set off
  assert.match(app, /if \(type === 'connection' && data && underWay\(data\.connection, now\(\)\)\) return selection\.place \?\? null;/);
  assert.match(app, /if \(ofJourney\(state\.selection\)\) shown = fromHere\(state\.selection\);/);
  assert.match(app, /const shown = fromHere\(selection\);[^;]*= shown;\s*const way = connectionWay\(shown\);/);
  // along the footpaths around that stop, which the page loads by the square it is in (#449): their place goes along nowhere
  assert.match(app, /askServer\(`api\/footpaths\?\$\{query\}`\)/);
  assert.match(withoutComments(read('footpaths.js')), /const query = String\(new URLSearchParams\(\{ at: squareOf\(stop\)\.join\(','\), reach: reachStep\(metres\) \}\)\);/);
  // drawn anew as they move only where that changes the minutes they walk
  assert.match(app, /if \(ownWalks\(selection\) !== selection\.walksShown\) showSelection\(\);/);
  assert.match(app, /state\.selection\.walksShown = ownWalks\(state\.selection\);/);
  // (the browser is asked for the position by one watch at a time)
  assert.match(app, /function startLocating\(\) \{\s*if \(watch !== null\) navigator\.geolocation\.clearWatch\(watch\);/);
  // (while the first answer is on its way there is no step of the history yet to come back to; a letter that comes as the
  // question goes is nobody's)
  assert.match(app, /const loading = state\.selection && !state\.selection\.loaded && Boolean\(state\.selection\.asking\);/);
  assert.match(app, /else if \(event\.target\.closest\('\.ends \.end'\) && loading\) return;/);
  assert.match(app, /const \{ asking \} = state;\s*if \(!asking\) return;\s*if \(asking\.wants\)/);
});

test('while the page goes a step back by itself, what writes an address waits for it: the click that shut the search, and the details closing (#430)', () => {
  const app = withoutComments(read('app.js'));
  // (the browser goes back a moment later, and would undo what was written meanwhile; a finger's click comes before that)
  assert.match(app, /function afterStepBack\(action\) \{\s*if \(!stepBack\) return false;\s*const before = stepBack;\s*stepBack = \(\) => \{\s*before\(\);\s*action\(\);\s*\};\s*return true;\s*\}/);
  assert.match(app, /document\.addEventListener\('click', \(event\) => \{\s*const \{ target \} = event;\s*if \(!afterStepBack\(\(\) => target\.dispatchEvent\(new event\.constructor\(event\.type, event\)\)\)\) return;\s*event\.stopImmediatePropagation\(\);\s*event\.preventDefault\(\);\s*\}, true\);/);
  assert.match(app, /function closePanel\(\) \{\s*if \(afterStepBack\(closePanel\)\) return;\s*if \(state\.adding\) closeSearch\(\);\s*hideQuestion\(true\);/);
});

test('back at a list of connections the page shows it as it was, and says that it is offline only where it is (#430)', () => {
  const app = withoutComments(read('app.js'));
  // (of one of them not where it has run: whether it is still the one it was, or the list from now has its place, the server says)
  assert.match(app, /if \(held && \(connectionLost\(\) \|\| state\.selection\?\.failing \|\| \(ofJourney\(held\.selection\) && stillAhead\(held\)\)\)\) \{\s*restoreHeld\(held, path\);\s*return true;/);
  assert.match(app, /const lost = !connecting && \(lostNow \|\| connectionLost\(\) \|\| Boolean\(state\.selection\?\.failing\)\);/);
});

test('an address of connections whose stop is gone looks for the one that is (#430)', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /const \{ gone \} = await res\.json\(\)\.catch\(\(\) => \(\{\}\)\);/);
  assert.match(app, /addressGone\(path, gone\);/);
  assert.match(app, /function addressGone\(path, stop = path\) \{/);
  assert.match(app, /const named = parseAddress\(stop\);/);
});

test('later connections on their way or refused are said as long as they are, not until the list is drawn again (#430)', () => {
  const app = withoutComments(read('app.js'));
  // (asked for with a pace that has changed meanwhile: not taken, and the button is itself again)
  assert.match(app, /open = state\.selection === selection && !selection\.left;\s*if \(selection\.askedWith !== askedWith\) \{\s*if \(open\) showSelection\(\);\s*return null;\s*\}/);
  assert.match(app, /function takeConnections\(selection, data\) \{[\s\S]*?Object\.assign\(selection, \{ laterBusy: false, earlierBusy: false \}\);[\s\S]*?const merged = mergeConnections\(kept, taken\(data\)\);\s*const when = selection\.when \?\? null;\s*return \{ \.\.\.merged, when, since: /);
});

test('the list of connections asks again by itself, with its own minutes, pace and longest walk, and keeps nothing of an answer with others (#430)', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /if \(type === 'journeys'\) return `api\/journeys\?\$\{new URLSearchParams\(\{ from: placeAsked\(start\), to: placeAsked\(goal\), \.\.\.setNow\(\), \.\.\.which \}\)\}`;/);
  assert.match(app, /selection\.type === 'journeys' \? JOURNEYS_REFRESH_MS : /);
  // (where a rider goes is kept in the page alone: not in the browser for a start without a connection)
  assert.match(app, /if \(entry\.board === null && selection\.type !== 'journeys' && !selection\.arrival && !selection\.near\) holdDetails\(/);
  assert.match(app, /holdLast\(entry\.board === null && selection\.type !== 'journeys' \? path : ''\)/);
});

test('a connection of the list opens at once as the list has it, at its address, and is asked for by its rides (#430)', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /select\('connection', ridesAsked\(connection\), \{ start: from, goal: to, mine: state\.selection\.mine, fit: true, from: sheetName\(\), answer: \{ now: at, realtimeAt: connection\.noRealtime \? null : data\.realtimeAt, from, to, list: data\.path, path: connection\.path, connection \} \}\);/);
  assert.match(app, /if \(type === 'connection'\) return `api\/connection\?\$\{new URLSearchParams\(\{ rides: id, from: placeAsked\(start\), to: placeAsked\(goal\), \.\.\.setNow\(\) \}\)\}`;/);
  assert.match(app, /const setNow = \(\) => \(\{ change: state\.change, pace: state\.pace, walk: state\.walk, \.\.\.\(leftOut\(\)\.length \? \{ without: leftOut\(\)\.join\(\) \} : \{\}\) \}\);/);
  // (its trips gone with a new timetable: found again by its address)
  assert.match(app, /else if \(another \|\| \(selection\.type === 'connection' && selection\.data && res\.status === 404\)\) \{\s*visited\.delete\(selection\.path\);\s*state\.selection = null;\s*openAddress\(\);\s*return;/);
  // (the way back says what it leads to, which its own name does not)
  assert.match(app, /'aria-label': state\.selection\.type === 'connection' && !fromSaved\(\) \? t\('connection\.back', \{ stop: state\.selection\.goal\.name \}\) : t\('panel\.back', \{ name: from \}\)/);
});

test('an open connection keeps its title to its times, which is what is shared, and opens again at its next stop (#430)', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /if \(!first && selection\.type === 'connection' && here\(\) === selection\.path\) document\.title = withPlainMarks\(detailsTitle\(\{ \.\.\.selection, data \}\)\);/);
  assert.match(app, /const onItsWay = type === 'trip' \|\| type === 'connection';\s*if \(!onItsWay\) panelBody\.scrollTop = 0;/);
  assert.match(app, /showSelection\(onItsWay\);/);
  // (a ride one gets on further along its trip is not at that stop before it is due there, where its known way has ended)
  assert.match(app, /return place && \{ \.\.\.place, k: -1 \};/);
});

test('the timeline of a connection: its rail goes on beside a platform below the name, and what points goes the way the page reads (#430)', () => {
  const css = withoutComments(read('style.css'));
  assert.match(css, /@container connection \(max-width: 340px\) \{[\s\S]*?\.connection \.row\.stop:has\(\.platform:not\(:empty\)\) \.rail \{ grid-row: 1 \/ span 2; --mark: calc\(50% - \d+px\); \}/);
  assert.match(css, /:root\[dir="rtl"\] :is\([^)]*\.connection \.ride > \.icon[^)]*\) \{ transform: scaleX\(-1\); \}/);
  assert.match(css, /:root\[dir="rtl"\] :is\([^{]*\.connection \.top \.to,[^{]*\{ unicode-bidi: plaintext; \}/);
});

test('the map draws every ride and walk of an open connection, rings its vehicles, and shows the whole of it once, as it does a line (#430)', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /const way = connectionWay\(shown\);\s*way\.rides\.forEach\(ride\);\s*walks\.push\(\.\.\.way\.walks\.map\(\(points\) => \(\{ points \}\)\)\);/);
  assert.match(app, /drawJoins\(\(route\?\.walks \?\? \[\]\)\.map\(\(walk\) => walkLine\(walk, zoom, big, project\)\), larger\);/);
  assert.match(app, /const chosenIds = chosenTrips\(selection\);\s*const isChosen = \(v\) => chosenIds\.includes\(v\.id\);/);
  assert.match(app, /if \(!selection\?\.fit \|\| !data\.rides\) return;\s*selection\.fit = false;\s*fitPoints\(wholeWay\(data\), glideNow\(\)\);/);
  assert.match(app, /const glideNow = \(\) => \(map\.isStyleLoaded\(\) \? \{\} : \{ duration: 0 \}\);/);
  assert.match(app, /function fitLine\(line\) \{\s*const bounds = state\.selection\?\.route\?\.bounds;\s*const glide = glideNow\(\);/);
  // (and once more at a start without a connection, when the map is there: as held, not as a trip)
  assert.match(app, /else if \(!selection\.kept\) \{\s*selection\.fit = true;\s*if \(selection\.type === 'connection'\) fitConnection\(selection\.data\);\s*else fitTrip\(\{ \.\.\.selection\.data, now: now\(\) \}\);/);
  // (each of its vehicles is in the answer, as far off as it is)
  const { state, pickedQuery } = vm.runInNewContext(`${part('const gotOff = ', '\n\n/**')}\n${part('const chosenTrips = ', '\n\n/**')}\n${part('const hoursAhead = ', '\n\n/**')}\n${part('function pickedQuery(', '\n/**')}\n({ state, pickedQuery })`, { state: {}, tripsAsked: panel.tripsAsked, now: () => 0, GONE_S: 30, VEHICLES_ASKED: 3, URLSearchParams });
  state.selection = { type: 'connection', id: 'a_20261116.0.1,b,c_20261116.2.3' };
  assert.equal(pickedQuery(), '&vehicle=a_20261116&vehicle=b%2Cc_20261116&lines=1');
  // (and of a list those of all its connections, as far as the server takes them, not the others of their lines, #438)
  state.selection = { type: 'journeys', onMap: { trips: [['a', 'b'], ['a', 'c'], ['d', 'e']] } };
  assert.equal(pickedQuery(), '&vehicle=a&vehicle=b&vehicle=c');
  state.selection = { type: 'journeys' };
  assert.equal(pickedQuery(), '');
});

test('a walk is drawn along its way, and at the two ends of the connection from and to the mark of the stop (#449)', () => {
  const app = read('app.js');
  const part = (from, to) => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)));
  // (a stop's mark is between its platforms, or from zoom 15 at each of its places)
  const places = { start: null, goal: [{ lat: 49, lon: 12.1, modes: ['bus'] }, { lat: 49, lon: 12.9, modes: ['tram'] }] };
  const { routeShown, walkLine } = vm.runInNewContext(`${part('function marksOf(', '/**\n * The line of a walk')}${part('function walkLine(', '/** What has been drawn of the ways')}${part('function routeShown(', '/**\n * The ring of the mark')}({ routeShown, walkLine });`, {
    PLACES_ZOOM: 15, MODES: ['tram', 'bus'], mergePlaces: (marks) => marks, openStop: ({ id }) => ({ id, modes: ['bus'], places: places[id] }),
    fromHere: ({ data }) => data, placeOf: ({ place }) => place ?? null, connectionWay: panel.connectionWay, pointsOf: panel.pointsOf, Set, Math,
  });
  const lineOf = (walk, zoom) => Array.from(walkLine(walk, zoom, false, (lat, lon) => [lon * 10, lat]), ({ x }) => Math.round(x));
  const [start, goal, near] = [{ id: 'start', lat: 49, lon: 10 }, { id: 'goal', lat: 49, lon: 12.5 }, { lat: 49, lon: 9 }];
  const ride = { path: [49, 11, 49, 11.5], stops: [{ lat: 49, lon: 11, station: 'a' }, { lat: 49, lon: 11.5, station: 'b' }] };
  const open = (first) => ({ type: 'connection', data: { from: start, to: goal, place: near, rides: [ride], connection: { legs: [first, { kind: 'ride', mode: 'bus' }, { kind: 'walk', path: [49, 11.5, 49.1, 11.8, 49, 12.2] }] } } });
  const [there, on] = routeShown(open({ kind: 'walk', path: [49, 10.2, 49, 11] })).walks;
  assert.deepEqual([lineOf(there, 12), lineOf(on, 12), lineOf(on, 16)], [[100, 102, 110], [115, 118, 122, 125], [115, 118, 122, 121]]);
  // (from where the visitor is there is no mark of a stop to come from)
  assert.deepEqual(lineOf(routeShown(open({ kind: 'walk', own: true })).walks[0], 12), [90, 110]);
  const list = (more, walk) => routeShown({ type: 'journeys', data: { from: start, to: goal, walk }, ...more }).walks.map((shown) => lineOf(shown, 12));
  assert.deepEqual(Array.from(list({}, { path: [49, 10.1, 49, 12.4] })), [[100, 101, 124, 125]]);
});

test('the ways of all connections of a list are on the map, those of a kind of transport in one stroke, with the stops where one gets on and off (#438)', () => {
  const route = vm.runInNewContext(`${part('function routeShown(', '/**\n * The ring of the mark')}routeShown;`, { fromHere: ({ data }) => data, placeOf: () => null, pointsOf: panel.pointsOf, Set });
  const stop = (station, lon) => ({ station, lat: 49, lon });
  const ways = [
    { mode: 'tram', path: [49, 10, 49, 11], stops: [stop('a', 10), stop('b', 11)] },
    { mode: 'bus', path: [49, 10, 49, 12], stops: [stop('a', 10), stop('c', 12)] },
    { mode: 'tram', path: [49, 11, 49, 12], stops: [stop('b', 11), stop('d', 12)] },
  ];
  const walks = [{ points: [{ lat: 49, lon: 12 }, { lat: 49, lon: 12.1 }] }];
  const selection = { type: 'journeys', data: { from: { id: 'a' }, to: { id: 'e' } }, onMap: { ways, walks } };
  const { parts, walks: drawn } = route(selection);
  // (the kind of the first way last, so on top where they cross)
  assert.deepEqual(Array.from(parts, ({ mode, own, paths, stops }) => [mode, Array.from(own, (way) => ways.indexOf(way)), paths.length, Array.from(stops, ({ key }) => key).join('')]), [['bus', [1], 1, 'ac'], ['tram', [0, 2], 2, 'abbd']]);
  assert.deepEqual(['a', 'b', 'c', 'd', 'e'].map((id) => parts[1].calls({ id })), [true, true, false, true, false]);
  assert.deepEqual([...drawn], walks);
  // (and the walk all the way, where one gets there on foot as well; before the ways are there, that alone or nothing)
  assert.equal(route({ ...selection, data: { ...selection.data, walk: { path: [49, 10, 49, 12] } } }).walks.length, 2);
  assert.equal(route({ ...selection, onMap: undefined }), null);
});

test('the lines of a list are named on their ways as in its rows, clear of the cards, the open stops and the stops one changes at (#438)', () => {
  const asked = [], stops = [];
  const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  const node = (box, hidden = false) => ({ hidden, getBoundingClientRect: () => box });
  const context = {
    // (as wide as 7 px a letter)
    ctx: { measureText: (text) => ({ width: 7 * text.length }) }, map: { getContainer: () => ({ ...node(rect(500, 0, 900, 800)), querySelector: () => node(rect(500, 780, 300, 20)) }), getBearing: () => 90, on() {} }, viewSize: { x: 900, y: 800 },
    badgeText: panel.badgeText, drawing: () => ({ t: (key) => ({ 'badge.kind.tram': 'Tram', 'badge.kind.bus': 'Bus' })[key] }), $: () => node(rect(512, 12, 420, 200)), panel: node(rect(0, 0, 0, 0), true), mapButtonBoxes: () => [rect(1350, 600, 40, 80)],
    RING_GAP: 5, RING_WIDTH: 2.5, NAME_HEIGHT: 16, nameWidth: (name) => 6 * name.length, pointsAt: (onMap, { id }) => [id, 0, id, 9], Math, Map, state: { position: null },
    placeStopsOnWays: (names, points, at, view, before) => { stops.push({ names, points, at, view, before }); return placeStopNames(names, points, at, view, before); },
    placeNamesOnWays: (labels, at, view, before) => { asked.push({ labels, at, view, before }); return new Map([['tram 4', { x: 100, y: 300, way: ways[0] }]]); },
  };
  const ways = [{ id: 0 }, { id: 1 }, { id: 2 }];
  const { namesOnWays, coveredBoxes } = vm.runInNewContext(`${part('/** What lies on the map', '\n/** Draws the names of lines')}\n({ namesOnWays, coveredBoxes });`, context);
  const onMap = { ways, laidWays: ways, next: [], changes: [], connections: ['first', 'second', 'third'], laid: { anchor: [49, 11] }, lines: [{ line: '4', mode: 'tram', both: true, ways: [ways[2], ways[0]], connections: ['second', 'third'] }, { line: 'RE1', mode: 'regional', both: false, ways: [ways[1]], connections: ['third'] }] };
  const open = [{ id: 's', x: 200, y: 300, w: 30, h: 16, name: 'Start', open: true, space: 9 }], marks = [{ id: 'm', name: 'Mitte', x: 400, y: 300, w: 20, h: 16, ringed: true, space: 9, hit: {} }, { id: 'o', x: 500, y: 300, w: 20, h: 16 }];
  const covered = coveredBoxes();
  const { lines: drawn, stops: beside } = namesOnWays(onMap, 12, () => [40, 50], { open, marks, dots: [] }, covered);
  const plain = (value) => JSON.parse(JSON.stringify(value));
  const [{ labels, at, view, before }] = asked;
  assert.deepEqual(plain(labels.map(({ key, w, lines }) => [key, w, lines.map(({ way, points }) => [way.id, points[0]])])), [['tram 4', 6 * 7 + 14 + 4, [[2, 2], [0, 0]]], ['regional RE1', 21 + 14 + 4, [[1, 1]]]]);
  assert.deepEqual([at.x, at.y, at.turn], [40, 50, -Math.PI / 2]);
  // (the header card, the buttons and the credits, from where the map begins; details that are not there do not count)
  assert.deepEqual(plain([view.width, view.height, view.covered]), [900, 800, [[12, 12, 420, 200], [0, 780, 300, 20], [850, 600, 40, 80]]]);
  // (the mark of an open stop with its ring and its name, and that of a stop one changes at; not that of any other)
  assert.equal(view.taken.length, 3);
  // (up to its letters, above and below which its box is empty)
  assert.deepEqual(plain(view.taken[1]), [200 + 15 + 9 - 2, 292 + 3, 5 * 6 + 4, 16 - 6]);
  assert.equal(before, undefined);
  // (the name of an open stop on the side where the ways are not, in any case; all of the ways count, where they are on the screen)
  assert.deepEqual(plain([stops[0].names.map(({ key, must }) => [key, must]), stops[0].points, stops[0].at]), [[['s', true]], [[0, 0, 0, 9], [1, 0, 1, 9], [2, 0, 2, 9]], { x: 40, y: 50, turn: -Math.PI / 2 }]);
  assert.deepEqual(plain([...beside].map(([mark, { left, y: middle }]) => [mark.id, left, middle])), [['s', 224, 300]]);
  // (with the connection that takes the way it is on, not another of the line)
  assert.deepEqual(plain(drawn), [{ x: 100, y: 300, w: 60, h: 24, text: 'Tram 4', mode: 'tram', connection: 'third', size: 1 }]);
  // (the names of the two ends and of where one changes keep clear of the vehicles of the next connection, which lie over them; not those of the lines, which would move with them)
  const riding = [[205, 280, 34, 34]];
  assert.equal([...namesOnWays({ ...onMap, sides: undefined }, 12, () => [40, 50], { open, marks, dots: [], riding }, covered).stops.values()][0].side, 'left');
  assert.ok(stops.at(-1).view.taken.some(([x]) => x === 205));
  assert.deepEqual([stops.at(-2).view.taken.some(([x]) => x === 205), asked.at(-1).view.taken.some(([x]) => x === 205)], [true, false]);
  asked.splice(1);
  // (nor of where the visitor is; and where the name of an open stop goes to the left, of that)
  context.state.position = { lat: 49, lon: 11 };
  namesOnWays({ ...onMap, names: undefined }, 12, () => [840, 50], { open: [{ ...open[0], x: 860 }], marks, dots: [] }, covered);
  assert.deepEqual(plain(asked.at(-1).view.taken.slice(0, 2)), [[840 - 20, 50 - 20, 40, 40], [860 - 15, 292, 30, 16]]);
  assert.deepEqual(plain(asked.at(-1).view.taken[2]), [860 - 15 - 9 - 30 - 2, 295, 34, 10]);
  context.state.position = null;
  // (read from afar all of it larger)
  namesOnWays({ ...onMap, size: 2 }, 12, () => [40, 50], { open, marks, dots: [] }, covered);
  assert.deepEqual(plain(asked.at(-1).labels.map(({ w, h }) => [w, h])), [[2 * (6 * 7 + 14 + 4), 48], [2 * (21 + 14 + 4), 48]]);
  // (the ways of the next connection are the last a name of a stop covers)
  assert.deepEqual([stops.at(-1).view.first.size, [...namesOnWays({ ...onMap, next: [ways[1]] }, 12, () => [40, 50], { open, marks, dots: [] }, covered) && stops.at(-1).view.first].map(([x]) => x)], [0, [1]]);
  // (all alike, whoever takes them, also where there is little room; those of the next connection on its way)
  const sized = (...connections) => {
    const lines = onMap.lines.map((line, i) => ({ ...line, connections: connections[i] }));
    namesOnWays({ ...onMap, lines }, 12, () => [40, 50], { open, marks, dots: [] }, covered);
    return plain(asked.at(-1).labels.map(({ h, lines: on }) => [h, on.map(({ first }) => first)]));
  };
  assert.deepEqual(sized(['second', 'first'], ['second']), [[24, [false, true]], [24, [false]]]);
  assert.deepEqual(sized(['second', 'third'], ['first']), [[24, [false, false]], [24, [true]]]);
  assert.ok(asked.at(-1).labels.every((label) => !('least' in label)));
  asked.splice(1);
  // (each frame from where they were in the one before; none before the ways are laid out)
  namesOnWays(onMap, 12, () => [40, 50], { open, marks, dots: [] }, covered);
  assert.equal(asked[1].before.get('tram 4').x, 100);
  assert.equal(stops.at(-2).before.get('s').side, 'right');
  const none = namesOnWays({ ...onMap, laid: null }, 12, () => [0, 0], { open: [], marks: [], dots: [] }, []);
  assert.deepEqual([plain(none.lines), none.stops.size], [[], 0]);
  // (where one changes with the next connection: on its mark, or on the dot where the map has none, at any zoom, but only where there is room beside the names of the lines, the dots and the other marks)
  const dots = [{ key: 'd', x: 600, y: 500, w: 9, h: 9, space: 5, out: 0, ringed: true }, { key: 'beside', x: 604, y: 500, w: 9, h: 9, space: 5, out: 0, ringed: true }];
  const changing = (more = {}) => namesOnWays({ ...onMap, sides: undefined, changes: [{ station: 'm', name: 'Mitte' }, { station: 'd', name: 'Dorf' }, { station: 'far', name: 'Fern' }], ...more }, 12, () => [40, 50], { open, marks, dots }, covered).stops;
  assert.deepEqual([...changing()].map(([mark]) => [mark.id ?? mark.key, mark.name]), [['s', 'Start'], ['m', 'Mitte'], ['d', 'Dorf']]);
  const { names, view: room } = stops.at(-1);
  assert.deepEqual(plain(names.map(({ key, must }) => [key, must])), [['m', false], ['d', false]]);
  // (the open stop, its name, the marks, the dots, of which two that lie on each other are one, also of two stations, and the name of the line)
  assert.equal(room.taken.length, 1 + 1 + 2 + 1 + 1);
  assert.deepEqual(plain(room.taken[4]), [600 - 4.5, 500 - 4.5, 13, 9]);
  assert.deepEqual([names[1].x, names[1].w], [602, 13]);
  // (so that there is room for its name right beside them, on either side; one further off is one of its own)
  assert.deepEqual(plain([...changing()].at(-1)[1].left), 602 + 6.5 + 5);
  dots[1].x = 612;
  changing();
  assert.deepEqual([stops.at(-1).names[1].x, stops.at(-1).view.taken.length], [600, 1 + 1 + 2 + 2 + 1]);
  dots[1].x = 604;
  assert.equal(room.taken[1][3], 16);
  // (and the names of the lines keep clear of the dots as well)
  assert.equal(asked.at(-1).view.taken.length, 1 + 1 + 1 + 2);
  // (not while the map is on its way there, but the two ends)
  context.map.isMoving = () => true;
  assert.deepEqual([...changing({ fitting: true })].map(([mark]) => mark.id), ['s']);
  // (the names of stops give way to them, and the vehicles lie over them)
  const code = withoutComments(read('app.js'));
  assert.match(code, /const \{ lines: wayNames, stops: beside \} = selection\?\.type === 'journeys' && selection\.onMap \? namesOnWays\(selection\.onMap, zoom, project, \{ open, marks, dots, riding \}, covered\) : \{ lines: \[\], stops: new Map\(\) \};[\s\S]*?placeNames\(around, \[\.\.\.obstacles, \.\.\.wayNames\.map\([\s\S]*?for \(const one of raised\) one\(\);[\s\S]*?for \(const v of state\.drawList\)/);
});

test('where one gets on, changes and gets off lies over the other stops and the visitor\'s position, with its name, as the names of the lines do, and under the vehicles (#438)', () => {
  const code = withoutComments(read('app.js'));
  const drawing = code.slice(code.indexOf('function draw() {'));
  // (with a connection or a list of them open; with anything else in the order it comes)
  assert.match(drawing, /const raised = \[\];\s*const paint = \(one\) => \(ofJourney\(selection\) \? raised\.push\(one\) : one\(\)\);/);
  assert.match(drawing, /if \(state\.position\) \{[\s\S]*?\n {2}\}\s*for \(const one of raised\) one\(\);[\s\S]*?for \(const v of state\.drawList\)/);
  // (the dots, the marks with a ring, the two ends, and the names)
  assert.match(drawing, /paint\(\(\) => stopDot\(x, y, ride\.mode, larger\)\);/);
  assert.match(drawing, /if \(mark\.ringed\) paint\(drawMark\);\s*else drawMark\(\);/);
  assert.match(drawing, /if \(mark\.open \|\| mark\.ringed\) paint\(\(\) => writeName\(mark, place\)\);\s*else writeName\(mark, place\);/);
  assert.match(drawing, /paint\(\(\) => drawWayNames\(wayNames\)\);/);
  // (each end of a list has its name once, also where the map has several marks of it, and a halo as large as the name)
  assert.match(drawing, /const stopNames = \[\.\.\.open\.filter\(\(mark\) => mark\.open \|\| selection\?\.type !== 'journeys'\), /);
  assert.match(drawing, /ctx\.lineWidth = 3\.5 \* \(mark\.size \?\? 1\);/);
  // (a tap there takes what is seen: a vehicle, then the name of a line, and one of these stops before another at the same place)
  const { layerOf } = vm.runInNewContext(`${part('const layerOf = ', '\n\n/**')}\n({ layerOf });`);
  const [vehicle, line, raised, stop] = [{ vehicle: {} }, { line: 'S1' }, { raised: true, station: {} }, { station: {} }].map(layerOf);
  assert.ok(vehicle < line && line < raised && raised < stop);
});

test('beside a board the walks, the stops and the two ends are larger with the ways (#438)', () => {
  const drawn = [];
  const ctx = { beginPath() {}, moveTo() {}, lineTo() {}, stroke() { drawn.push([ctx.lineWidth, ctx.dash]); }, fill() {}, setLineDash(dash) { if (dash.length) ctx.dash = Array.from(dash); }, arc: (x, y, r) => drawn.push(r) };
  const { drawJoins, stopDot } = vm.runInNewContext(`${part('function drawJoins(', '\n/**')}\n${part('function stopDot(', '\n/**')}\n({ drawJoins, stopDot });`, { ctx, colors: { mode: {} } });
  drawJoins([[{ x: 0, y: 0 }, { x: 1, y: 1 }]]);
  drawJoins([[{ x: 0, y: 0 }, { x: 1, y: 1 }]], 2);
  assert.deepEqual(drawn.splice(0), [[2, [3, 4]], [4, [6, 8]]]);
  stopDot(0, 0, 'bus', 1);
  stopDot(0, 0, 'bus', 2);
  assert.deepEqual(drawn.map((one) => (Array.isArray(one) ? one[0] : one)), [3.5, 2, 7, 4]);
  const code = withoutComments(read('app.js'));
  assert.match(code, /const larger = \(selection\?\.type === 'journeys' && selection\.onMap\?\.size\) \|\| 1;/);
  assert.match(code, /drawJoins\(\(route\?\.walks \?\? \[\]\)\.map\(\(walk\) => walkLine\(walk, zoom, big, project\)\), larger\);/);
});

test('a pointer that rests on the name of a line is told which connection it opens, but not on a board, where it opens none (#438)', () => {
  const code = withoutComments(read('app.js'));
  assert.match(code, /const opens = Boolean\(hit\) && !\(hit\.line && state\.board !== null\);\s*map\.getContainer\(\)\.classList\.toggle\('clickable', opens\);/);
  assert.match(code, /tooltip\.hidden = !opens \|\| !hovering\.matches \|\| Boolean\(hit\.named && !hit\.line\);\s*if \(tooltip\.hidden\) return;\s*tooltip\.textContent = hit\.line \? aimName\(hit\) : hit\.vehicle \? vehicleSummary\(hit\.vehicle\) : hit\.station\.name;/);
  // (on two lines where it takes several, as when it arrives comes last; beside the crosshair as well)
  assert.deepEqual(code.match(/tooltip\.style\.whiteSpace = [^;]*;/g), ["tooltip.style.whiteSpace = hit.line ? 'normal' : '';", "tooltip.style.whiteSpace = aim?.line ? 'normal' : '';"]);
  assert.match(code, /aim\.line \? \(state\.board === null \? aimName\(aim\) : null\) : aim\.named && !unseen \? null/);
});

test('the names of the lines come once the map is on the ways, spread out for where it stops, not for where it came from (#438)', () => {
  const placed = [];
  const page = { moving: true, asked: 0 };
  const context = { map: { isMoving: () => page.moving, on: (event, run) => { page[event] = run; } }, state: { selection: null }, askDraw: () => { page.asked += 1; } };
  const settled = vm.runInNewContext(`${part('/** Whether the names', '\n/**')}\nwaysSettled;`, context);
  const onMap = { fitting: true, names: 'from there' };
  assert.deepEqual([settled(onMap), onMap.names], [false, 'from there']);
  // (as the map stops, one more frame)
  context.state.selection = { onMap };
  page.moveend();
  page.moving = false;
  assert.deepEqual([page.asked, settled(onMap), onMap.names, onMap.fitting], [1, true, undefined, false]);
  // (and as the visitor moves the map they stay on their ways)
  Object.assign(page, { moving: true });
  onMap.names = 'here';
  page.moveend();
  assert.deepEqual([page.asked, settled(onMap), onMap.names, placed.length], [1, true, 'here', 0]);
  const code = withoutComments(read('app.js'));
  assert.match(code, /const settled = waysSettled\(onMap\);[\s\S]*?if \(!settled\) \{/);
});

test('where one gets on and changes has its ring at any zoom, every other stop of a route from close by (#438)', () => {
  const stopsSeen = vm.runInNewContext(`${part('/** The parts of a route with those of its stops', '\n}')}\n}\nstopsSeen;`, { ROUTE_STOPS_ZOOM: 11 });
  const parts = [{ mode: 'bus', stops: ['a', 'b', 'c'] }, { mode: 'tram', stops: ['d', 'e'] }];
  const seen = (type, zoom) => Array.from(stopsSeen({ parts }, { type }, zoom), ({ stops }) => stops.join(''));
  assert.deepEqual(['journeys', 'connection', 'trip', 'line'].map((type) => seen(type, 11)), Array(4).fill(['abc', 'de']));
  assert.deepEqual(['journeys', 'connection', 'trip', 'line'].map((type) => seen(type, 10.9)), [['abc', 'de'], ['ac', 'de'], [], []]);
  assert.equal(stopsSeen(null, null, 12).length, 0);
  const code = withoutComments(read('app.js'));
  assert.match(code, /const routeParts = stopsSeen\(route, selection, zoom\);/);
  assert.match(code, /dots\.push\(\{ x, y, [^}]*key: stop\.key/);
  // (with a name, a stop to tap on as any other, which needs no mark on the map for that)
  assert.match(code, /const station = mark\.station \?\? mark\.hit\?\.station \?\? /);
  assert.match(part('function namesOnWays(', '\n/**'), /station: \{ id: change\.station, name: change\.name/);
});

test('a tap on a way of a list opens the next connection that takes it, as the name of its line does (#438)', () => {
  const [tram, bus] = [{ id: 'tram' }, { id: 'bus' }];
  const context = {
    state: { covers: [], nameHits: [], hits: [], board: null }, onFreeMap: () => true, STOP_HIT_PX: 14, NAME_REACH_PX: 6, VEHICLE_RING_PX: 22, nearestOnWays: nearestWay,
    pointsAt: (onMap, way, zoom) => (zoom === 12 && way === tram ? [0, 0, 100, 0] : [0, 100, 100, 100]), badgeText: panel.badgeText, drawing: () => ({ t: () => 'Tram' }),
  };
  const app = `${constants(['WAY_REACH_PX', 'FINGER_PX']).join('\n')}\n${part('function hiddenByBubble(', '\n/** Whether what is drawn')}\n${part('/** The way of a list', '\nconst tooltip')}\nhitTest;`;
  const hitTest = vm.runInNewContext(app, context);
  const connections = ['first', 'second', 'third'];
  const onMap = { laid: {}, laidWays: [tram, bus], connections, lines: [{ line: '8', mode: 'tram', both: false, ways: [tram], connections: ['third'] }, { line: '4', mode: 'tram', both: true, ways: [bus, tram], connections: ['first', 'second'] }] };
  const waysDrawn = { onMap, zoom: 12, at: { x: 10, y: 10, turn: 0 } };
  const found = (x, y, { hits = [], nameHits = [], finger = false, covers = [] } = {}) => { Object.assign(context.state, { hits, nameHits, covers, waysDrawn }); return hitTest({ x, y }, { finger }); };
  const { x, y, line, connection } = found(60, 17);
  assert.deepEqual([x, y, line, connection], [60, 10, 'Tram 4', 'second']);
  // (as far as a mouse, or a finger, needs)
  assert.deepEqual([found(60, 19), found(60, 32, { finger: true })?.connection, found(60, 33, { finger: true })], [null, 'second', null]);
  // (after what is drawn there: a vehicle, a stop and its name; before a stop a finger is only near, but not before a vehicle that is within its reach)
  const near = { x: 60, y: 34, r: 12, ring: 22, vehicle: {} }, stop = { x: 60, y: 12, r: 14, station: {} }, name = { x: 60, y: 12, r: 0, box: [50, 5, 40, 16], station: {}, named: true };
  assert.deepEqual([found(60, 24, { hits: [near] }), found(60, 12, { hits: [stop] }), found(60, 12, { nameHits: [name] })], [near, stop, name]);
  assert.equal(found(60, 18, { hits: [near], finger: true }), near);
  assert.equal(found(60, 18, { nameHits: [{ ...name, box: [50, 30, 40, 16] }], finger: true }).connection, 'second');
  // (a finger that covers two of them side by side takes the first, a mouse the one it is on)
  const { pointsAt } = context;
  context.pointsAt = (map, way) => (way === tram ? [0, 0, 100, 0] : [0, 8, 100, 8]);
  assert.deepEqual([found(60, 19), found(60, 19, { finger: true })].map((hit) => hit.connection), ['first', 'second']);
  context.pointsAt = pointsAt;
  // (nor under a bubble, which lies over the ways)
  assert.equal(found(60, 12, { covers: [[0, 0, 200, 40]] }), null);
  context.state.waysDrawn = null;
  assert.equal(hitTest({ x: 60, y: 12 }), null);
  const code = withoutComments(read('app.js'));
  assert.match(code, /state\.waysDrawn = strands \? \{ onMap: selection\.onMap, zoom, at: [^}]*\} : null;/);
});

test('the ways of a list are all as wide as that of an open trip, and those of the next connection lie over the others (#438)', () => {
  const drawn = [];
  const ctx = { save() {}, restore() {}, translate() {}, rotate() {}, stroke({ at }) { drawn.push([ctx.strokeStyle, ctx.lineWidth, at.length]); } };
  const Path2D = class { at = []; moveTo(...to) { this.at.push(to); } lineTo(...to) { this.at.push(to); } };
  const { strokesOf, drawStrands } = vm.runInNewContext(`${part('/** What has been drawn of the ways', '\n/** What lies on the map')}\n({ strokesOf, drawStrands });`, { ctx, Path2D, map: { getBearing: () => 0 }, colors: { mode: { bus: 'purple', tram: 'red', regional: 'grey' } }, metresPerPixel: () => 1, RIDE_PX: 4, COMING_PX: 2, COMING_EASE_PX: 40, comingRides: panel.comingRides, Map, Set });
  const [bus, tram, train, tram2] = ['bus', 'tram', 'regional', 'tram'].map((mode, id) => ({ id, mode }));
  // (as routeShown has them: a part for each kind, that of the first connection last)
  const parts = [{ mode: 'regional', own: [train] }, { mode: 'bus', own: [bus] }, { mode: 'tram', own: [tram, tram2] }];
  const strokes = (next) => Array.from(strokesOf(parts, { next }), ({ mode, ways }) => [mode, Array.from(ways, ({ id }) => id).join()]);
  assert.deepEqual(strokes([tram, bus]), [['regional', '2'], ['tram', '3'], ['bus', '0'], ['tram', '1']]);
  // (where all are of one connection, or that has none on the map)
  assert.deepEqual(strokes([bus, tram, train, tram2]), [['regional', '2'], ['bus', '0'], ['tram', '1,3']]);
  assert.deepEqual(strokes([]), [['regional', '2'], ['bus', '0'], ['tram', '1,3']]);
  // (larger beside a board; the two of a kind are two strokes, also in the next frame, which has them kept: here a way has as many points as its number and two)
  const ways = [bus, tram, train, tram2];
  const onMap = { next: [tram, bus], size: 1.5, laidWays: ways, laid: { anchor: [49, 11], strand: (k) => Array(2 * (k + 2)).fill(k) } };
  for (let frame = 0; frame < 2; frame++) drawStrands(parts, onMap, 12, () => [0, 0]);
  assert.deepEqual(drawn, [...Array(2)].flatMap(() => [['grey', 6, 4], ['red', 6, 5], ['purple', 6, 2], ['red', 6, 3]]));
  const code = withoutComments(read('app.js'));
  assert.match(code, /const RIDE_PX = 4;/);
  assert.match(code, /ctx\.globalAlpha = 0\.8;\s*ctx\.lineWidth = RIDE_PX;\s*ctx\.stroke\(\);/);
});

test('a vehicle that is still to come to where one gets on has a thin line from it to there (#438)', () => {
  const { wayThere } = vm.runInNewContext(`${part('/** What has been drawn of the ways', '\n/** What lies on the map')}\n({ wayThere });`, { RIDE_PX: 4, COMING_PX: 2, COMING_EASE_PX: 40, comingRides: panel.comingRides, Map, Set });
  // (from a by b into a street to c and back out of it by b to d, and on to where one gets on)
  const [a, b, c, d, on] = [[49, 11], [49, 11.1], [49.1, 11.1], [49, 11.2], [49, 11.3]];
  const before = { path: [a, b, b, c, c, b, b, d, d, on].flat(), calls: [[0, -600], [2, -480], [4, -360], [6, -240], [8, -120]] };
  const there = (at, since) => { const way = wayThere(before, { lat: at[0], lon: at[1] }, since); return way && Array.from({ length: way.length / 2 }, (_, i) => [way[2 * i], way[2 * i + 1]]).filter((point, i, all) => !i || String(point) !== String(all[i - 1])); };
  // (from where it is, though that is off its way a little)
  assert.deepEqual(there([49.001, 11.05], -540), [[49.001, 11.05], b, c, b, d, on]);
  // (in the street on its way in, and out: which one says the timetable)
  assert.deepEqual(there([49.05, 11.1], -420), [[49.05, 11.1], c, b, d, on]);
  assert.deepEqual(there([49.05, 11.1], -300), [[49.05, 11.1], b, d, on]);
  assert.deepEqual(there([49, 11.25], -30), [[49, 11.25], on]);
  // (where its delay has just changed: by where it is, as far as the stop before and after)
  assert.deepEqual([there([49, 11.15], -300), there([49, 11.15], -100)], [[[49, 11.15], d, on], [[49, 11.15], d, on]]);
  // (not begun yet, at the stop, and once it has left there)
  assert.deepEqual(there(a, -660), [a, b, c, b, d, on]);
  assert.deepEqual(there(on, -5), [on]);
  assert.deepEqual([there(on, 0), there([49, 11.35], 60)], [null, null]);
  // (round and round, as on a ring: not from the round before)
  const ring = [[49, 11], [49.1, 11.1], [49, 11.2], [48.9, 11.1]];
  const rounds = { path: [...ring, ...ring, ring[0]].flat(), calls: Array.from({ length: 8 }, (_, k) => [k, 60 * (k - 8)]) };
  assert.deepEqual([-470, -230].map((since) => wayThere(rounds, { lat: 49.01, lon: 11.01 }, since).length / 2), [9, 5]);
});

test('which vehicles still come to where one gets on: of the connections of a list, or of an open one, each to the first stop it is taken from (#438)', async () => {
  const ride = (trip, call) => ({ kind: 'ride', trip: `${trip}_20261116`, from: { call, dep: 1000 + call }, until: { call: call + 2 } });
  const way = (id) => ({ mode: 'bus', path: [49, 10, 49, id], stops: [{ station: 'a', lat: 49, lon: 10 }, { station: 'y', lat: 49, lon: id }] });
  // (each ride has a way of its own, and a way to it but where its trip begins there)
  const page = listWithWays([], { askServer: async (url) => {
    const lists = new URL(url, 'https://example.org/').searchParams.getAll('rides').map((one) => one.split(','));
    const all = [...new Set(lists.flat())];
    const calls = all.filter((one) => !one.includes('.0.'));
    return { ok: true, json: async () => ({ ways: all.map((_, k) => way(11 + k)), before: calls.map((one) => ({ path: [one], calls: [] })), connections: lists.map((rides) => ({ rides: rides.map((one) => all.indexOf(one)), walks: Array(rides.length + 1).fill(null), before: rides.map((one) => (one.includes('.0.') ? null : calls.indexOf(one))) })) }) };
  } });
  page.show([{ legs: [ride('a', 0), ride('b', 7)] }, { legs: [ride('b', 4)] }, { legs: [ride('a', 3), { kind: 'walk' }, ride('c', 2)] }]);
  await page.settled();
  const { coming, ways } = page.selection.onMap;
  // (b is taken from its call 4 before its call 7; a begins where the first of them gets on)
  assert.deepEqual(Array.from(coming, ({ trip, dep, before, way: to }) => [trip, dep, before.path[0], ways.includes(to)]), [['b_20261116', 1004, 'b_20261116.4.6', true], ['c_20261116', 1002, 'c_20261116.2.4', true]]);
  const { comingOf } = vm.runInNewContext(`${part('/** What has been drawn of the ways', '\n/** What lies on the map')}\n({ comingOf });`, { RIDE_PX: 4, COMING_PX: 2, COMING_EASE_PX: 40, comingRides: panel.comingRides, Map, Set });
  assert.equal(comingOf(page.selection), coming);
  // (an open one once its answer has come, which says it with each of its rides)
  const legs = [{ kind: 'walk' }, { ...ride('d', 5), mode: 'tram' }, { ...ride('e', 0), mode: 'bus' }];
  const open = { type: 'connection', data: { connection: { legs } } };
  assert.equal(comingOf(open).length, 0);
  open.data.rides = [{ before: { path: ['d'], calls: [] } }, { before: null }];
  assert.deepEqual(Array.from(comingOf(open), ({ trip, dep, mode, before }) => [trip, dep, mode, before.path[0]]), [['d_20261116', 1005, 'tram', 'd']]);
  assert.deepEqual([comingOf(null), comingOf({ type: 'trip', data: {} }), comingOf({ type: 'journeys' })].map((none) => none.length), [0, 0, 0]);
});

test('the thin line goes from where the vehicle is drawn over to the way as it lies beside others, under all of them, and only while the vehicle is on the map (#438)', () => {
  const drawn = [];
  const ctx = { save() {}, restore() {}, stroke({ at }) { drawn.push([ctx.strokeStyle, ctx.lineWidth, at]); } };
  const Path2D = class { at = []; moveTo(...to) { this.at.push(to.map(Math.round)); } lineTo(...to) { this.at.push(to.map(Math.round)); } };
  const vehicles = new Map([['a', { lat: 0, lon: 100, delay: 60 }], ['b', { lat: 0, lon: 50, delay: null }], ['new', { lat: null, lon: null }], ['away', { lat: 0, lon: 0 }]]);
  const { drawComing } = vm.runInNewContext(`${part('/** What has been drawn of the ways', '\n/** What lies on the map')}\n({ drawComing });`, {
    ctx, Path2D, state: { vehicles }, placeNow: (v) => (v === vehicles.get('away') ? null : v), colors: { mode: { bus: 'purple', tram: 'red' } }, metresPerPixel: () => 1, anchorOn: () => ({ x: 0, y: 0, turn: 0 }), RIDE_PX: 4, COMING_PX: 2, COMING_EASE_PX: 40, comingRides: panel.comingRides, Map, Set,
  });
  const project = (lat, lon) => [lon, lat];
  const before = { path: [0, 0, 0, 180, 0, 200], calls: [[0, -100]] };
  const [bus, tram] = [{ mode: 'bus' }, { mode: 'tram' }];
  const coming = [['a', bus], ['b', tram], ['new', bus], ['away', bus], ['none', bus]].map(([trip, way]) => ({ trip, dep: 1000, before, mode: way.mode, way }));
  // (the way of the bus lies ten pixels beside its street, that of the tram on it: the line goes over to it in the last forty)
  const onMap = { coming, size: 2, laidWays: [bus, tram], laid: { anchor: [49, 11], strand: (k) => (k ? [200, 0, 300, 0] : [200, 10, 300, 10]) } };
  drawComing({ type: 'journeys', onMap }, 12, project, 1030);
  assert.deepEqual(drawn.splice(0), [['purple', 4, [[100, 0], [180, 5], [200, 10]]], ['red', 4, []]].slice(0, 1));
  // (where the lines lie on each other that of the first connection is on top; that of the tram has left by now without a delay, that of the bus is a minute late)
  drawComing({ type: 'journeys', onMap }, 12, project, 990);
  assert.deepEqual(drawn.splice(0).map(([color, , at]) => [color, at[0]]), [['red', [50, 0]], ['purple', [100, 0]]]);
  // (where others share its street it lies beside them all along, as laid out: from the vehicle on, here 80 m before the third point of the way, whose strand begins at the second)
  const beside = Object.assign([110, 7, 130, 7, 170, 7, 200, 10], { along: [0, 20, 60, 90] });
  const laid = { anchor: [49, 11], coming: [{ first: 1, lengths: [0, 90] }], strand: (k) => (k === 2 ? beside : [200, 10, 300, 10]) };
  const street = { path: [0, 0, 0, 110, 0, 200], calls: [[0, -100]] };
  const lying = (lon) => {
    vehicles.set('a', { lat: 0, lon, delay: 0 });
    drawComing({ type: 'journeys', onMap: { coming: [{ ...coming[0], before: street }], size: 1, laidWays: [bus, tram], laidComing: [street], laid } }, 12, project, 960);
    return drawn.splice(0)[0][2];
  };
  assert.deepEqual(lying(120), [[120, 0], [130, 7], [170, 7], [200, 10]]);
  // (before its strand begins as it is)
  assert.deepEqual(lying(50), [[50, 0], [110, 7], [130, 7], [170, 7], [200, 10]]);
  vehicles.set('a', { lat: 0, lon: 100, delay: 60 });
  // (with one connection open, or before the ways are laid out, on its street and as wide as beside a list)
  const legs = [{ kind: 'ride', trip: 'a', mode: 'bus', from: { call: 1, dep: 1000 } }];
  drawComing({ type: 'connection', data: { connection: { legs }, rides: [{ before }] } }, 12, project, 1030);
  assert.deepEqual(drawn.splice(0), [['purple', 2, [[100, 0], [180, 0], [200, 0]]]]);
  const code = withoutComments(read('app.js'));
  assert.match(code, /const COMING_PX = 2;/);
  assert.match(code, /drawComing\(selection, zoom, project, time\);\s*if \(strands && route\) drawStrands\(/);
  assert.match(code, /const target = placeNow\(v, time\);\s*if \(!target\) continue;/);
});

test('the map is put on what one rides and walks, from the start to the goal, and not on where the vehicles come from (#438)', () => {
  const from = { lat: 49, lon: 10 }, to = { lat: 49, lon: 12 };
  const far = { path: [40, 1, 49, 10.5], calls: [[0, -600]] };
  const ride = { path: [49, 10.5, 49, 11.5], stops: [{ lat: 49, lon: 10.5 }, { lat: 49, lon: 11.5 }] };
  const whole = panel.wholeWay({ from, to, connection: { legs: [{ kind: 'walk' }, { kind: 'ride' }] }, rides: [{ ...ride, before: far }] });
  assert.ok(!whole.includes(40) && whole.includes(11.5));
  const shown = panel.waysShown({ from: { id: 'a', ...from }, to: { id: 'z', ...to } }, [{ legs: [{ kind: 'ride', trip: 't_20261116', line: '1', mode: 'bus', from: { call: 4, station: 'b' }, until: { call: 5, station: 'c' } }] }], () => ({ rides: [{ mode: 'bus', ...ride }], walks: [null, null], before: [far] }));
  assert.ok(!panel.wholeList({ from, to }, shown).includes(40));
});

test('a vehicle one has got off stands out no longer, nor has it the ring (#438)', () => {
  const page = { time: 0 };
  const { chosenTrips, standingOut } = vm.runInNewContext(`${part('const gotOff = ', '\n\n/**')}\n${part('const chosenTrips = ', '\n\n/**')}\n${part('const hoursAhead = ', '\n\n/**')}\n${part('function standingOut(', '\n/**')}\n({ chosenTrips, standingOut });`, { tripsAsked: panel.tripsAsked, connectionLeaves: () => 900, MINUTES_MAX: 60, now: () => page.time, GONE_S: 30, Set });
  const legs = [{ kind: 'ride', until: { arr: 1000, arrDelay: 60 } }, { kind: 'walk' }, { kind: 'ride', until: { arr: 2000, arrDelay: null } }];
  const selection = { type: 'connection', id: 'a_20261116.0.2,b_20261116.3.5', data: { connection: { legs } }, along: [{ id: 'a_20261116', from: 0, until: 1060 }, { id: 'other', from: 0, until: 5000 }] };
  const at = (time) => { page.time = time; return [Array.from(chosenTrips(selection)), [...standingOut(selection, time)].toSorted()]; };
  const [a, b] = ['a_20261116', 'b_20261116'];
  assert.deepEqual(at(1080), [[a, b], [a, b, 'other']]);
  assert.deepEqual(at(1100), [[b], [b, 'other']]);
  assert.deepEqual(at(2040), [[], ['other']]);
  // (until its answer has come nothing is known of that)
  assert.deepEqual(Array.from(chosenTrips({ type: 'connection', id: selection.id })), [a, b]);
});

test('the name of a line on the map opens the next connection with it, before a stop there and after a vehicle; on a board, where the rows are not tapped, nothing (#438)', () => {
  const opened = [];
  const context = { state: { covers: [], nameHits: [], hits: [], board: null }, onFreeMap: () => true, STOP_HIT_PX: 14, NAME_REACH_PX: 6, openConnection: (key) => { opened.push(key); }, connectionKey: ({ key }) => key, select: () => assert.fail(), onBoard: () => assert.fail() };
  const { hitTest, openHit, hitKey } = vm.runInNewContext(`${part('function hiddenByBubble(', '\n/** Whether what is drawn')}\n${part('/** The way of a list', '\nconst tooltip')}\n${part('function openHit(', '\n// ---------- the crosshair')}\n${part('const hitKey = ', '\n\n/**')}\n({ hitTest, openHit, hitKey });`, context);
  const name = { x: 0, y: 0, r: 0, box: [-20, -12, 40, 24], line: 'S1', named: true, connection: { key: 'a' } };
  const vehicle = { x: 0, y: 0, r: 12, vehicle: { id: 1 } }, stop = { x: 0, y: 0, r: 14, station: { id: 's' } };
  const found = (hits, point = { x: 0, y: 0 }, more) => { Object.assign(context.state, { hits, nameHits: [name] }); return hitTest(point, more); };
  assert.deepEqual([found([stop]), found([vehicle]), found([], { x: 0, y: 20 }, { finger: true }), found([], { x: 0, y: 20 })], [name, vehicle, name, null]);
  assert.deepEqual([openHit(name), opened, hitKey(name)], [true, ['a'], 'line S1']);
  context.state.board = 50;
  assert.deepEqual([openHit(name), opened.length], [false, 1]);
  const code = withoutComments(read('app.js'));
  assert.match(code, /nameHits\.push\(\.\.\.wayNames\.map\(\(\{ x, y, w, h, text, connection \}\) => \(\{ x, y, r: 0, box: \[x - w \/ 2, y - h \/ 2, w, h\], line: text, connection, named: true \}\)\)\);/);
  // (what a mouse can press on; what the keyboard hears of it is the connection it opens)
  assert.match(code, /if \(hit\.line\) return state\.board === null \? connectionInShort\(hit\.connection, connectionsShown\(state\.selection\.data, now\(\)\), drawing\(\)\) : hit\.line;/);
  assert.match(code, /cross\.opened = hit\.line \? null : \{/);
});

/** Runs what asks for the ways of the connections of a list (#438). */
function listWithWays(connections, more = {}) {
  const page = { asked: [], answers: [], drawn: 0, polls: 0, time: 1e12, laid: 0, fits: 0 };
  const selection = { type: 'journeys', start: { lat: 49, lon: 10 }, goal: { lat: 49, lon: 12 }, data: { from: { id: 'a', lat: 49, lon: 10 }, to: { id: 'z', lat: 49, lon: 12 } } };
  const context = {
    MODES, URLSearchParams, Map, Set, Date: { now: () => page.time }, state: { selection, pace: 5, board: null }, waysShown: panel.waysShown, ridesAsked: panel.ridesAsked, tripsAsked: panel.tripsAsked, placeAsked,
    fromHere: ({ data }) => data, pickedQuery: () => JSON.stringify(selection.onMap?.trips), pickedChanged: (before) => { if (before !== context.pickedQuery()) page.polls += 1; }, askDraw: () => { page.drawn += 1; }, fitList: () => { page.fits += 1; }, connectionsShown: ({ connections = [] }) => connections, now: () => 0, heldShown: (one) => Boolean(one.failing), boardSize: () => 1, console: { warn() {} },
    startStrands: async () => { page.scripts = (page.scripts ?? 0) + 1; if (!page.noScript) context.setLayOut((ways, order, coming) => { page.laid += 1; return { ways, coming }; }); },
    askServer: async (url) => {
      const { searchParams } = new URL(url, 'https://example.org/');
      const rides = searchParams.getAll('rides');
      page.asked.push(rides);
      const answer = page.answers.shift() ?? 200;
      if (answer === 'lost') throw new TypeError('lost');
      // (all on one way, each with a walk after it; a trip named "gone" is none of the timetable)
      return { ok: answer === 200, json: async () => ({ ways: [{ mode: 'bus', path: [49, 10, 49, 11.9], stops: [{ station: 'a', lat: 49, lon: 10 }, { station: 'y', lat: 49, lon: 11.9 }] }], connections: rides.map((one) => (one.startsWith('gone') ? null : { rides: [0], walks: [null, null] })) }) };
    },
    ...more,
  };
  const run = vm.runInNewContext(`${part('const WAYS_ASKED = ', '\n/** Has the script')}\nconst setLayOut = (made) => { layOutWays = made; };\n({ showWays, waysKept, setLayOut })`, context);
  context.setLayOut = run.setLayOut;
  return Object.assign(page, { selection, context, waysKept: run.waysKept, show: (list = connections) => run.showWays(selection, list), settled: () => new Promise((done) => setTimeout(done, 5)) });
}
const ridden = (trip) => ({ legs: [{ kind: 'ride', mode: 'bus', trip: `${trip}_20261116`, from: { call: 0 }, until: { call: 2 } }, { kind: 'walk' }] });

test('the ways of the connections of a list are asked for once, eight at a time, and only those the page has not had (#438)', async () => {
  const list = Array.from({ length: 10 }, (_, k) => ridden(`t${k}`));
  const page = listWithWays(list);
  page.show();
  // (their vehicles are asked for at once)
  assert.deepEqual([page.polls, page.selection.onMap.trips[9]], [1, ['t9_20261116']]);
  await page.settled();
  assert.deepEqual(page.asked.map((rides) => rides.length), [8, 2]);
  // (ten connections on one way, which is drawn once, with one walk)
  assert.deepEqual([page.selection.onMap.ways.length, page.selection.onMap.walks.length, page.laid], [1, 1, 1]);
  assert.ok(page.drawn > 0);
  // the first has left and another has come
  page.show([...list.slice(1), ridden('gone')]);
  await page.settled();
  page.show([...list.slice(1), ridden('gone')]);
  await page.settled();
  assert.deepEqual([page.asked.slice(2), page.laid, page.polls], [[['gone_20261116.0.2']], 1, 2]);
  // (after an hour anew, as a new timetable may have given a trip's id to another; what was known stays until then)
  page.time += 3_700_000;
  page.show(list.slice(1, 3));
  assert.equal(page.selection.onMap.ways.length, 1);
  await page.settled();
  assert.deepEqual(page.asked.slice(3), [['t1_20261116.0.2', 't2_20261116.0.2']]);
  // (and what no list has shown for that long is let go of)
  assert.deepEqual(page.waysKept.size, 2);
});

test('without an answer for the ways the list stays as it is, and they are asked for again a while later (#438)', async () => {
  for (const answer of ['lost', 503]) {
    const page = listWithWays([ridden('a')]);
    page.answers = [answer, answer];
    page.show();
    await page.settled();
    page.show();
    await page.settled();
    assert.deepEqual([page.asked.length, page.selection.onMap.ways.length], [1, 0], String(answer));
    page.time += 31_000;
    page.show();
    await page.settled();
    page.time += 31_000;
    page.show();
    await page.settled();
    assert.deepEqual([page.asked.length, page.selection.onMap.ways.length], [3, 1], String(answer));
  }
  // (not where the connection is known to be lost; nor for a board without a map)
  const lost = listWithWays([ridden('a')]);
  lost.selection.failing = true;
  lost.show();
  const none = listWithWays([]);
  none.show();
  await none.settled();
  assert.deepEqual([lost.asked, none.asked, none.selection.onMap.ways], [[], [], []]);
  // (another selection meanwhile: kept for the list, but neither drawn nor the map moved)
  const gone = listWithWays([ridden('a')]);
  gone.show();
  gone.context.state.selection = {};
  const { drawn, fits } = gone;
  await gone.settled();
  assert.deepEqual([gone.drawn, gone.fits, gone.waysKept.size], [drawn, fits, 1]);
});

test('the ways of a list are laid out again only where they are others, not where they come in another order (#438)', async () => {
  // (each connection on a way of its own)
  const way = (id) => ({ mode: 'bus', path: [49, 10, 49, id], stops: [{ station: 'a', lat: 49, lon: 10 }, { station: 'y', lat: 49, lon: id }] });
  const page = listWithWays([], { askServer: async (url) => {
    const rides = new URL(url, 'https://example.org/').searchParams.getAll('rides');
    return { ok: true, json: async () => ({ ways: rides.map((one) => way(parseInt(one.slice(1), 10))), connections: rides.map((_, k) => ({ rides: [k], walks: [null, null] })) }) };
  } });
  const ids = () => page.selection.onMap.ways.map(({ path }) => path[3]).join();
  const [a, b, c] = ['t11', 't12', 't13'].map(ridden);
  page.show([a, b]);
  await page.settled();
  assert.deepEqual([ids(), page.laid], ['11,12', 1]);
  page.show([b, a]);
  assert.deepEqual([ids(), page.laid, page.selection.onMap.next[0].path[3]], ['12,11', 1, 12]);
  assert.deepEqual(page.selection.onMap.laid.ways.map(({ path }) => path[3]).join(), '11,12');
  page.show([b, c]);
  await page.settled();
  assert.equal(ids(), '12,13');
  // (once without the way that has gone, and once with the one that has come)
  assert.equal(page.laid, 3);
  // (with those that vehicles still have to come, each once; not again as one of them has come)
  const [x, y] = [{ path: ['x'], calls: [] }, { path: ['y'], calls: [] }];
  const kept = [...page.waysKept.values()];
  kept.forEach(({ way: one }, k) => { one.before = [[x], [y], [y]][k]; });
  page.show([a, b, c]);
  assert.deepEqual([page.laid, page.selection.onMap.laidComing.map(({ path }) => path[0]).join(), page.selection.onMap.laid.coming.map(({ mode, path }) => `${mode} ${path}`).join()], [4, 'x,y', 'bus x,bus y']);
  kept[0].way.before = [null];
  page.show([a, b, c]);
  assert.deepEqual([page.laid, page.selection.onMap.coming.length], [4, 2]);
  // (the points of each are those of its own place in what was laid out)
  const pointsAt = vm.runInNewContext(`${part('/** What has been drawn of the ways', '\n/**\n * The strokes')}\npointsAt;`, { metresPerPixel: () => 1, Map });
  const [one, other] = [{}, {}];
  const onMap = { ways: [other, one], laidWays: [one, other], laid: { anchor: [49, 10], strand: (k) => [k] } };
  assert.deepEqual([pointsAt(onMap, one, 9)[0], pointsAt(onMap, other, 9)[0]], [0, 1]);
  assert.equal(pointsAt({ ...onMap, strands: undefined, laidComing: [x, y] }, y, 9)[0], 3);
});

test('the ways are asked for as soon as the list has its answer after a connection lost, and the script that lays them out again after it did not come (#438)', async () => {
  // (the details' answer comes before the map's: that one alone still counts as lost)
  const page = listWithWays([ridden('a')]);
  page.answers = ['lost'];
  page.show();
  await page.settled();
  const connected = vm.runInNewContext(`${part('function connected(', '\n/** An answer for the open details did not')}\nconnected;`, { givenLive: panel.givenLive, now: () => 0, realtimeState: () => 'live', say() {}, markLost() {}, $: () => ({}) });
  page.selection.failing = true;
  page.show();
  await page.settled();
  assert.equal(page.asked.length, 1);
  connected(page.selection, page.selection.data);
  page.show();
  await page.settled();
  assert.deepEqual([page.asked.length, page.selection.onMap.ways.length], [2, 1]);

  const without = listWithWays([ridden('a')]);
  without.noScript = true;
  without.show();
  await without.settled();
  assert.deepEqual([without.scripts, without.selection.onMap.ways.length, without.selection.onMap.laid], [1, 1, null]);
  without.noScript = false;
  without.show();
  await without.settled();
  assert.deepEqual([without.asked.length, without.scripts, without.laid], [1, 2, 1]);
  without.show();
  await without.settled();
  assert.equal(without.scripts, 2);
});

test('a list that is about its end raises the sheet until that is in sight, once, and lowers it again for any other (#470)', () => {
  const sheet = ({ own = 420, sized = false, needs = 600, open = true } = {}) => {
    const page = { height: own, scrolled: null, natural: 0, end: true };
    const classes = new Set(sized ? ['sized'] : []);
    const panel = { get offsetHeight() { return page.height; }, style: { height: '' }, classList: { contains: (name) => classes.has(name) } };
    const context = {
      panel, leaveDialog: { open: false }, travelDialog: { open: false }, sheetRaised: null, sheetOpen: () => open, sheetHeights: () => [180, 420, 640], Math,
      // (a head of 200 px, and the end line so far down its list)
      panelBody: { scrollTop: 0, get clientHeight() { return page.height - 200; }, getBoundingClientRect: () => ({ top: 300 }), querySelector: () => (page.end ? { getBoundingClientRect: () => ({ bottom: 300 + needs - 214 }) } : null) },
      restSheet: (height) => { page.height = height; panel.style.height = `${height}px`; classes.add('sized'); },
      restNatural: () => { page.natural++; page.height = own; panel.style.height = ''; classes.delete('sized'); },
    };
    const calls = vm.runInNewContext(`${part('function showEnd(', '\n/**')}\n${part('function lowerSheet(', '\n/**')}\n({ showEnd, lowerSheet });`, context);
    return { page, panel, context, ...calls };
  };
  const one = sheet();
  const selection = { askedWith: 'a' };
  one.showEnd(selection, { waiting: true });
  assert.equal(one.page.height, 420, 'not for the list before, while the new one is on its way');
  one.showEnd(selection, {});
  assert.deepEqual([one.page.height, one.context.panelBody.scrollTop], [600, 0], 'as high as it takes');
  assert.equal(selection.fit, true, 'and the map to the ways again, in what is left of it');
  // (once: from then on it is the rider's)
  one.page.height = 420;
  one.showEnd(selection, {});
  assert.equal(one.page.height, 420);
  one.page.height = 600;
  // (and for any other list as high as by itself, but not where somebody has moved it since)
  one.page.end = false;
  const others = [{ askedWith: 'b' }, { askedWith: 'c' }];
  for (const other of others) one.showEnd(other, {});
  assert.deepEqual([one.page.natural, one.page.height, ...others.map(({ fit }) => fit)], [1, 420, true, undefined]);
  const moved = sheet();
  moved.showEnd(selection, {});
  assert.equal(moved.page.height, 420, 'shown already');
  moved.showEnd({ askedWith: 'b' }, {});
  moved.panel.style.height = '500px';
  moved.lowerSheet();
  assert.equal(moved.page.natural, 0);

  // where the highest is not enough, the list begins at its end; so it does beside the map, where there is no sheet, and in one pulled down
  const long = sheet({ needs: 900 });
  long.showEnd({ askedWith: 'a' }, {});
  assert.deepEqual([long.page.height, long.context.panelBody.scrollTop], [640, 260]);
  const wide = sheet({ needs: 900, open: false });
  wide.showEnd({ askedWith: 'a' }, {});
  assert.deepEqual([wide.page.height, wide.context.panelBody.scrollTop], [420, 480]);
  const low = sheet({ own: 300, sized: true });
  low.showEnd({ askedWith: 'a' }, {});
  assert.deepEqual([low.page.height, low.context.panelBody.scrollTop], [300, 300]);
});

test('beside a board the names on the ways are as much larger as its type is (#438)', () => {
  const sizeOf = (board, font) => vm.runInNewContext(`${part('/** How much larger', '\n/**')}\nboardSize();`, { state: { board }, panelBody: {}, getComputedStyle: () => ({ fontSize: `${font}px` }), Math });
  // (a list; a phone and a laptop; Full HD, where they are 20 px high at least; and never huge)
  assert.deepEqual([sizeOf(null, 16), sizeOf(40, 16), sizeOf(40, 23)], [1, 1, 1]);
  assert.ok(sizeOf(50, 36.7) * 13 >= 20, String(sizeOf(50, 36.7) * 13));
  assert.equal(sizeOf(50, 60), 2);
  assert.match(withoutComments(read('app.js')), /selection\.onMap = \{ \.\.\.selection\.onMap, connections, trips: [^\n]*, size: boardSize\(\) \};/);
});

test('the map shows the ways of the connections the list shows, or of those a board beside it has room for (#438)', () => {
  const rows = (board, seen, about) => vm.runInNewContext(`${part('/** The connections a board has room for', '\n/**')}\n${part('function connectionsOnMap(', '\n/**')}\nconnectionsOnMap({});`, { state: { board }, fromHere: () => ({}), now: () => 0, connectionsShown: () => ['a', 'b', 'c', 'later'], journeysContext: () => ({}), boardShown: () => ({ shown: ['a', 'b', 'c'], about: about ?? {} }), boardRows: () => seen });
  assert.deepEqual([rows(null, 0), rows(50, 2), rows(100, 2)].map((list) => Array.from(list)), [['a', 'b', 'c', 'later'], ['a', 'b'], []]);
  // (one that ends with the connection that matters has room for the last ones, #470)
  assert.deepEqual([rows(50, 2, { end: 3 }), rows(50, 0, { end: 3 }), rows(50, 9, { end: 3 })].map((list) => Array.from(list)), [['b', 'c'], [], ['a', 'b', 'c']]);
  const app = withoutComments(read('app.js'));
  // (as the list is drawn, and as a board has another size: with the rows it has room for then)
  assert.match(app, /else \{\s*const notYet = [\s\S]{0,900}?panelBody\.scrollTop = scrollTop;\s*showEnd\(state\.selection, context\);\s*showWays\(state\.selection, connectionsOnMap\(state\.selection\)\);\s*\}/);
  assert.match(app, /function fitJourneysBoard\(\) \{\s*fitBoard\(\);\s*const \{ selection \} = state;\s*if \(selection\?\.type !== 'journeys' \|\| !selection\.data \|\| selection\.left\) return;\s*showWays\(selection, connectionsOnMap\(selection\)\);\s*fillBoard\(\);\s*\}/);
  assert.equal(app.match(/ fitJourneysBoard\(\);/g).length, 2);
});

test('beside an open connection the map has the vehicles it rides with and those of its lines on the stretches it takes, and no others (#430)', () => {
  const app = read('app.js');
  const part = (from, to) => {
    const at = app.indexOf(from), end = app.indexOf(to, at);
    assert.ok(at > 0 && end > at, from);
    return app.slice(at, end);
  };
  // (a tap finds a vehicle before a stop under it, and a lifted favourite before both)
  const context = { state: { covers: [], nameHits: [], hits: [] }, onFreeMap: () => true, STOP_HIT_PX: 14, NAME_REACH_PX: 6 };
  const hitTest = vm.runInNewContext(`${part('function hiddenByBubble(', '\n/** Whether what is drawn')}\n${part('/** The way of a list', '\nconst tooltip')}\nhitTest;`, context);
  const found = (...hits) => {
    context.state.hits = hits.map((hit) => ({ y: 0, r: 12, ...hit }));
    return hitTest({ x: 0, y: 0 })?.is;
  };
  const vehicle = { is: 'vehicle', x: 6, vehicle: {} }, stop = { is: 'stop', x: 1, station: {} }, loved = { is: 'loved', x: 7, station: {}, above: true };
  assert.deepEqual([found(stop, vehicle), found(loved, vehicle), found(stop)], ['vehicle', 'loved', 'stop']);
  // (a bubble hides all but what is in it)
  const inBubble = { is: 'in bubble', x: 2, vehicle: {}, top: true };
  context.state.covers = [[-50, -20, 100, 40]];
  assert.deepEqual([found(vehicle), found(loved), found(inBubble, vehicle, loved)], [undefined, undefined, 'in bubble']);

  const code = withoutComments(app);
  // (which they are the server says, with each answer for the connection; until the first one only those it rides with are there)
  assert.match(code, /if \(shown\.vehicles\) state\.selection\.along = shown\.vehicles;/);
  // (at each moment those it rides with, wherever they are, and of the others of its lines those that are on a stretch it takes then)
  const standingOut = vm.runInNewContext(`const ofJourney = (one) => /^(journeys|connection)$/.test(one?.type), chosenTrips = () => ['ridden', 'later'], hoursAhead = () => false;\n${part('function standingOut(', '\n/**')}\nstandingOut;`);
  const along = [{ id: 'ridden', from: 10, until: 20 }, { id: 'behind', from: 15, until: 30 }, { id: 'twice', from: 0, until: 12 }, { id: 'twice', from: 25, until: 40 }];
  const out = (time) => [...standingOut({ type: 'connection', data: {}, along }, time)].toSorted();
  assert.deepEqual([10, 14, 15, 22, 30, 31].map(out), [['later', 'ridden', 'twice'], ['later', 'ridden'], ['behind', 'later', 'ridden'], ['behind', 'later', 'ridden'], ['behind', 'later', 'ridden', 'twice'], ['later', 'ridden', 'twice']]);
  const ids = new Set(['a']);
  assert.equal(standingOut({ type: 'line', ids }, 0), ids);
  assert.deepEqual([standingOut(null, 0), standingOut({ type: 'trip' }, 0), standingOut({ type: 'connection' }, 0)], [null, null, null]);
  // (opened from its list those it rides with at once: the others do not come back until the server has answered)
  assert.deepEqual([...standingOut({ type: 'connection', data: {} }, 0)], ['ridden', 'later']);
  // (from one of these to the next the others do not come back until there is an answer: none are on the map; opened from
  // the whole map all stay until then, and so they do where no answer comes, and beside a stop or a trip)
  for (const type of ['line', 'connection', 'journeys']) assert.deepEqual([standingOut({ type, opening: true }, 0, true).size, standingOut({ type, opening: true }, 0, false), standingOut({ type, opening: false }, 0, true)], [0, null, null], type);
  for (const type of ['station', 'trip']) assert.equal(standingOut({ type, opening: true }, 0, true), null, type);
  assert.equal(standingOut({ type: 'line', opening: true, data: {}, ids }, 0, true), ids);
  assert.match(code, /state\.selection = \{ type, id, data: null, opening: true, /);
  assert.match(code, /\}\s*selection\.opening = false;\s*const pause = /);
  assert.match(code, /const own = standingOut\(selection, time, state\.alone\);\s*state\.alone = Boolean\(own\);/);
  // (of a list the vehicles of all its connections, #438, once it has some; the ring is for those of the next one alone)
  const { list, chosen } = vm.runInNewContext(`${part('const gotOff = ', '\n\n/**')}\n${part('const chosenTrips = ', '\n\n/**')}\n${part('const hoursAhead = ', '\n\n/**')}\n${part('function standingOut(', '\n/**')}\n({ list: standingOut, chosen: chosenTrips });`, { tripsAsked: panel.tripsAsked });
  const trips = [['a', 'b'], ['a', 'c']];
  assert.deepEqual([[...list({ type: 'journeys', onMap: { trips } }, 0)], [...chosen({ type: 'journeys', onMap: { trips } })]], [['a', 'b', 'c'], ['a', 'b']]);
  assert.deepEqual([list({ type: 'journeys', onMap: { trips: [] } }, 0), list({ type: 'journeys' }, 0), [...chosen({ type: 'journeys' })]], [null, null, []]);
  // (whatever kinds the map shows, and with their line at any zoom)
  // (and no others: what is open is all there is to see)
  // (each comes back where it is by then, not gliding there from where it was last seen)
  assert.match(code, /if \(own \? !own\.has\(v\.id\) : !state\.enabled\.has\(v\.mode\)\) \{\s*v\.lat = null;\s*continue;\s*\}/);
  assert.match(code, /if \(!labeled && !own\) \{/);
  // (at full strength, those of its rides last)
  assert.doesNotMatch(code, /FADED|\bfaded\b|holdsOwn/);
  assert.match(code, /for \(const group of \[\.\.\.groups\]\.sort\(\(one, other\) => holdsChosen\(one\) - holdsChosen\(other\)\)\) \{/);
  // (and all of them where the answer is thinned out)
  assert.match(code, /if \(selection\?\.type === 'connection'\) return hoursAhead\(selection\) \? picked : `\$\{picked\}&lines=1`;/);
});

test('beside an open line, a connection or a list of them no other vehicle is on the map, and the note that vehicles load once the connection is back comes once theirs have gone', () => {
  const app = read('app.js');
  const code = withoutComments(app);
  // (what stands out are the vehicles of the open line, or those on the way of the open connection: nothing else has any)
  assert.match(code, /selection\.ids = new Set\(line\.vehicles\.map\(\(v\) => v\.id\)\);/);
  assert.equal(code.match(/selection\.(ids|along) = /g).length, 2);
  assert.doesNotMatch(code, /\bonly\.has\(|const only = selection/);
  assert.match(code, /const labeled = zoom >= LABEL_ZOOM;/);
  assert.match(code, /left\.all\+\+;\s*if \(beyondKnown\(v, time\) \|\| isChosen\(v\)\) left\.open\+\+;/);

  const from = app.indexOf('function mapNote('), to = app.indexOf('\nfunction hideTip', from);
  assert.ok(from > 0 && to > from);
  const said = (left, selection, { enabled = ['bus'], lost = true } = {}) => {
    const node = { hidden: true };
    const context = {
      mapNoteText: null, mapNoteNode: node, chipCounts: new Map([['bus', { parentElement: { hidden: false } }]]), panel: { hidden: !selection }, tip: { hidden: true }, offer: { hidden: true },
      state: { lost, board: null, display: null, enabled: new Set(enabled) }, t: (key) => key, placeBubble: () => {}, offerWaits: () => false, ofJourney: (one) => /^(journeys|connection)$/.test(one?.type),
    };
    vm.runInNewContext(`${app.slice(from, to)}\nmapNote(left, selection);`, { ...context, left, selection: selection && { failing: true, ...selection } });
    return !node.hidden;
  };
  assert.deepEqual([said({ all: 0, open: 0 }, null), said({ all: 2, open: 0 }, null), said({ all: 0, open: 0 }, null, { enabled: [] })], [true, false, false]);
  // a line: once none of its own is left, which go on by its stops as long as they can, whatever kinds are shown
  assert.deepEqual([said({ all: 2, open: 2 }, { type: 'line' }), said({ all: 0, open: 0 }, { type: 'line' }, { enabled: [] })], [false, true]);
  // connections: as a line
  for (const type of ['connection', 'journeys']) assert.deepEqual([said({ all: 2, open: 2 }, { type }), said({ all: 0, open: 0 }, { type }, { enabled: [] })], [false, true], type);
  // a trip, beside which the others are on the map: once none is left but its own, which goes on by its stops
  assert.deepEqual([said({ all: 3, open: 1 }, { type: 'trip' }), said({ all: 1, open: 1 }, { type: 'trip' })], [false, true]);
  assert.equal(said({ all: 0, open: 0 }, { type: 'line' }, { lost: false }), false);
});

test('a connection says that it has run only where it is shown anew after that, and leads to those from now in its own place (#430)', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /const over = connectionOver\(shown\.connection, now\(\)\);\s*state\.selection\.ran \?\?= over;/);
  assert.match(app, /if \(type === 'connection'\) return !connectionOver\(data\.connection, at - GONE_S\);/);
  // (which is heard as well)
  assert.match(app, /if \(first && context\.ran\) say\(t\('connection\.ran'\)\);/);
  assert.match(app, /ran: state\.selection\.ran && over/);
  // (the list is one step back where it was opened from it; else it takes this step, also that of one opened from those kept, #476)
  assert.match(app, /function connectionsFromNow\(\) \{\s*const \{ start, goal, mine, from \} = state\.selection;\s*if \(from && !fromSaved\(\)\) \{\s*history\.back\(\);\s*return;\s*\}\s*stepHeld = true;\s*select\('journeys', null, \{ start, goal, mine, from \}\);/);
  // (and the address of one whose live data is gone opens the list, which says so)
  assert.match(app, /select\('journeys', null, \{ start: found\.from, goal: found\.to, when, mine: history\.state\?\.mine, ran: found\.ran, counted: loaded, addressed: true/);
});

test('while the server has too many questions for connections, the page asks again after 5, 10 and 20 s, and then waits for the button, or as a board goes on (#430, #438)', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /const BUSY_MS = \[5000, 10_000, 20_000\];/);
  assert.match(app, /else if \(first && selection\.type === 'journeys' && res\.status === 503\) showBusy\(selection\);\s*else if \(selection\.type === 'journeys' && res\.status === 503\) \{[\s\S]*?\}\s*else if \(first\) \{/);
  // (that it asks again only while it does)
  assert.match(app, /const again = \(selection\.busy = \(selection\.busy \?\? 0\) \+ 1\) <= BUSY_MS\.length \|\| asksOn\(\);/);
  assert.match(app, /busy: busy \? \(busy <= BUSY_MS\.length \|\| asksOn\(\) \? 'again' : 'last'\) : null/);
  // (nor at one whose address has no board, which shows them on the map alone)
  assert.match(app, /const asksOn = \(\) => FIXED \|\| state\.board !== null;/);
  assert.match(app, /const text = busyText\(again, \{ t \}\);\s*say\(text\);/);
  // (a list that is there goes on being asked for as ever after that, and a board, which has no button: nobody stands at a wall)
  assert.match(app, /const pause = selection\.busy \? BUSY_MS\[selection\.busy - 1\] \?\? \(selection\.data \|\| asksOn\(\) \? JOURNEYS_REFRESH_MS : undefined\) : /);
  // (and the delays of what it shows meanwhile grey after a while, as without a connection, but it does not say it is offline)
  assert.match(app, /panel\.classList\.toggle\('stale', stage === 1 \|\| old\);/);
  // (an answer ends it, and the button begins anew)
  assert.match(app, /selection\.loaded = true;\s*delete selection\.busy;/);
});

test('what a search for connections comes to is heard, once: that it takes a while, the first of them, that there are none (#430)', () => {
  const app = withoutComments(read('app.js'));
  // (where there is only the walk to there, that and that there are none; and before them what is said of the time they are for, #470)
  assert.match(app, /const rows = found\(':is\(\.row\.journey, \.conn\) > \.spoken, \.rows-end, \.conns > \.end'\);/);
  // (before it, where the list is in place of a shared one that has run, that; and that the nearest stop is further than their longest walk, #449)
  // (the first the visitor can reach from where they are, once it is there: the next ones may all leave before)
  assert.match(app, /if \(!hushed && \(first \|\| \(selection\.unheard && heard\)\)\) say\(\[\.\.\.\['\.ran', '\.passed', '\.farther'\]\.map\(\(line\) => panelHead\.querySelector\(line\)\?\.textContent\), heard\]\.filter\(Boolean\)\.join\(' '\)\);\s*selection\.unheard = !heard \|\| \(hushed && \(first \|\| selection\.unheard\)\);/);
  assert.match(app, /said\.textContent = t\('panel\.loading'\);\s*say\(t\('panel\.loading'\)\);/);
  // (back from one of them by the keyboard: on its row)
  assert.match(app, /if \(selection\.type === 'connection' && selection\.data\) return \(\) => \[\.\.\.panelBody\.querySelectorAll\('\[data-journey\]'\)\]\.find\(\(node\) => node\.dataset\.journey === connectionKey\(selection\.data\.connection\)\)/);
});

test('the page says "offline" of its own connection, not a word that connections to travel have as well (#430)', async () => {
  for (const key of ['panel.offline', 'panel.offlineStale', 'panel.loadFailed', 'departures.whenBack', 'languages.offline', 'status.noConnection', 'map.vehiclesLoad']) {
    assert.doesNotMatch(en[key], /connection/i, key);
    assert.doesNotMatch((await import('../public/locales/de.js')).default[key], /Verbindung/, key);
  }
});

test('the walk to a stop close by stays on one line where it fits on one (#430)', () => {
  assert.match(read('style.css'), /\.row\.departure\.merged > \.stop \.walk \{ display: inline-block; \}/);
});

test('the longest walk is one of five buttons right after the walking pace, with how far that is beneath them, and is sent for connections and the stops close by (#449)', () => {
  const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
  const at = html.indexOf('<div class="setting" role="group" aria-labelledby="longest-label" aria-describedby="longest-reach">');
  assert.ok(html.indexOf('id="pace-speed"') < at && at < html.indexOf('id="travel-said"'), 'after the walking pace, the last of the sheet');
  assert.equal(html.indexOf('<div class="setting"', html.indexOf('id="pace-speed"')), at);
  const row = html.slice(at, html.indexOf('id="travel-said"', at));
  assert.match(row, /<span id="longest-label" data-i18n="longest\.label">Maximum walking time<\/span>\s*<div class="segmented">/);
  assert.deepEqual([...row.matchAll(/<button type="button" data-walk-choice="(\d+)" aria-pressed="(\w+)">(\d+)<\/button>/g)].map((match) => match.slice(1)), [['5', 'false', '5'], ['10', 'true', '10'], ['15', 'false', '15'], ['20', 'false', '20'], ['30', 'false', '30']]);
  assert.match(row, /<span class="under" id="longest-reach"><\/span>/);
  const app = withoutComments(read('app.js'));
  assert.match(app, /walk: walkOf\(loadSetting\('walk', WALK\)\),/);
  // (each figure as the language writes it, said with its minutes; the reach, to 10 m and never more than it is, goes with the pace)
  assert.match(app, /button\.textContent = formatNumber\(walk\);\s*button\.setAttribute\('aria-label', t\('change\.said', \{ count: walk \}\)\);/);
  assert.match(app, /\$\('longest-reach'\)\.textContent = t\('longest\.reach', \{ count: state\.walk, metres: Math\.floor\(reachOf\(state\.walk, state\.pace\) \/ 10\) \* 10 \}\);/);
  assert.match(app.slice(app.indexOf('function showPace() {'), app.indexOf('function setPace(')), /showWalk\w*\(\);/);
  // (another one is a new question, as another pace is)
  assert.match(app, /saveSetting\('walk', walk\);\s*if \(state\.selection\?\.arrival \|\| state\.selection\?\.near \|\| ofJourney\(state\.selection\)\) askAfresh\(\);/);
  // (above the connections it opens the sheet at the one that is chosen, right below the pace)
  assert.match(app, /else if \(event\.target\.closest\('\.journey-facts \.longest'\)\) openTravel\(by, event, document\.querySelector\('\[data-walk-choice\]\[aria-pressed="true"\]'\)\);/);
  // (the sign of what goes beyond it stands out from the text beside it)
  assert.match(read('style.css'), /\.panel-head \.farther \.icon \{[^}]*color: var\(--accent\);/);
});

test('the walking pace is a spin button of five steps after the minutes to change, with what a step means beneath it, sent for the stops close by (#430)', () => {
  const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
  const at = html.indexOf('<span id="pace-label" data-i18n="pace.label">Walking pace</span>');
  assert.ok(html.indexOf('id="change-label"') < at && at < html.indexOf('id="longest-label"'), 'after the minutes to change, before the longest walk');
  const row = html.slice(at, html.indexOf('<div class="setting"', at));
  assert.match(row, /<button type="button" id="pace-less" tabindex="-1" aria-label="Slower" data-i18n-aria-label="pace\.less">−<\/button>/);
  assert.match(html, /<div class="setting" role="group" aria-labelledby="pace-label">\s*<span id="pace-label"/);
  assert.match(row, /<span class="field steps" id="pace" role="spinbutton" tabindex="0" aria-valuemin="3" aria-valuemax="7" aria-labelledby="pace-label" aria-describedby="pace-speed">/);
  assert.match(row, /<button type="button" id="pace-more" tabindex="-1" aria-label="Faster" data-i18n-aria-label="pace\.more">\+<\/button>/);
  assert.deepEqual([...row.matchAll(/<span data-i18n="(pace\.\w+)">([^<]+)<\/span>/g)].map((match) => match.slice(1)), [['pace.verySlow', 'Very slow'], ['pace.slow', 'Slow'], ['pace.normal', 'Normal'], ['pace.fast', 'Fast'], ['pace.veryFast', 'Very fast']]);
  assert.match(row, /<span class="under" id="pace-speed"><\/span>/);
  // (and under the minutes to change that they come on top of a walk, which their field says too)
  assert.match(html.slice(html.indexOf('id="change-more"'), at), /<span class="under" id="change-hint" data-i18n="change\.hint">on top of any walk<\/span>/);
  const app = withoutComments(read('app.js'));
  assert.match(app, /changeField\.setAttribute\('aria-describedby', \[changeBefore\.id, changeAfter\.id, 'change-hint'\]\.join\(' '\)\);/);
  // (kept in the browser, and read back as one of the five whatever was kept)
  assert.match(app, /pace: paceOf\(loadSetting\('pace', PACE\)\),/);
  assert.match(app, /paceField\.setAttribute\('aria-valuetext', t\('pace\.said', \{ step: names\[step\]\.textContent, kmh: state\.pace \}\)\);/);
  assert.match(app, /paceLess\.setAttribute\('aria-disabled', String\(step === 0\)\);/);
  assert.match(app, /paceMore\.setAttribute\('aria-disabled', String\(step === PACES\.length - 1\)\);/);
  assert.match(app, /arrival \|\| near \? `&near=1&pace=\$\{state\.pace\}&walk=\$\{state\.walk\}` : ''/);
  // (the names share one cell, so that − and + stay where they are from step to step)
  const css = read('style.css');
  // (the settings are taller with it: where the screen, or the visitor's letters, leave them no room, what is in their box
  // scrolls, with a shade at the foot while more follows)
  // (the sheet they are in has the same: on a phone held sideways its last rows are below what is in sight)
  assert.match(css, /\.bubble-body \{[^}]*max-height: calc\(100dvh - [^}]*overflow-y: auto;/);
  assert.match(css, /\.bubble-body, #travel \.dialog-body \{ background: [^}]*local,[^}]*scroll; \}/);
  // (− and + keep the focus, so a screen reader is told what they set, of the minutes to change as well)
  assert.match(html, /<p class="spoken" id="travel-said" role="status"><\/p>/);
  assert.match(app, /setChange\(Math\.min\([^;]+;\s*travelSaid\.textContent = t\('change\.said', \{ count: state\.change \}\);/);
  assert.match(app, /setPace\(stepPace\(state\.pace, key\)\);\s*travelSaid\.textContent = paceField\.getAttribute\('aria-valuetext'\);/);
  assert.match(css, /\.stepper \.steps > span \{ grid-area: 1 \/ 1; visibility: hidden; \}/);
  assert.match(css, /\.stepper \.steps > \[data-current\] \{ visibility: visible; \}/);
  assert.match(css, /\.stepper \.field:has\(input:focus-visible\), \.stepper \.field:focus-visible \{ z-index: 1; outline: 2px solid var\(--accent\);/);
});

test('what index.html hides from screen readers is no stop for the keyboard either', () => {
  // (the weekdays above the calendar of a time to leave are words alone, which every day of it says as well, #470)
  // (and so are what stands between the hour and the minute on its clock, and the number its hand is on, a second time)
  const words = ['<div class="names" id="leave-weekdays" aria-hidden="true">', '<span aria-hidden="true">', '<div class="numbers on" id="clock-on" aria-hidden="true">'];
  const hidden = (read('index.html').match(/<[a-z][^>]*\saria-hidden="true"[^>]*>/g) ?? []).filter((tag) => !words.includes(tag));
  // the arrows of the row of filters on a phone
  assert.equal(hidden.length, 2);
  for (const tag of hidden) {
    assert.match(tag, /^<button /, tag);
    assert.match(tag, /\stabindex="-1"/, `${tag} could be reached with the Tab key`);
  }
});

test('index.html carries the English texts and marks them for translation', () => {
  const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
  // (as the browser reads them: "&#38;" is "&", as the server writes it, see escapeHtml in server/lib/page.js)
  const decoded = (value) => value.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)));
  assert.match(html, /<html lang="en">/);
  let marked = 0;
  // a start tag, the text that follows it and whether the element ends there
  for (const [, tag, attributeText, text, end] of html.matchAll(/<([a-z][\w-]*)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*>([^<]*)(?=(<\/?[\w-]*))/g)) {
    const attributes = new Map([...attributeText.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(([, name, value]) => [name, value ?? '']));
    for (const [name, key] of attributes) {
      if (name === 'data-i18n') {
        // (translatePage replaces all the element contains)
        assert.equal(end, `</${tag}`, `<${tag} data-i18n="${key}"> may contain text only`);
        assert.equal(decoded(text), en[key], `<${tag} data-i18n="${key}">`);
        marked++;
      } else if (name.startsWith('data-i18n-')) {
        const attribute = name.slice('data-i18n-'.length);
        assert.ok(ATTRIBUTES.includes(attribute), `${name}: ${attribute} is not in ATTRIBUTES of i18n.js`);
        assert.equal(decoded(attributes.get(attribute)), en[key], `<${tag} ${attribute}> with ${name}="${key}"`);
        marked++;
      }
    }
  }
  assert.ok(marked > 0);
  assert.equal(marked, html.match(/\sdata-i18n(-[a-z-]+)?=/g).length, 'a data-i18n attribute this test did not understand');
});

// app.js gets the elements of the page by their ids, and stops at the first
// one that is not there.
test('what app.js writes into the address bar keeps the stop or the line that is open', () => {
  // (the page has a base, where the instance is: an address of a query alone would be taken from there, without the path)
  const writes = [...withoutComments(read('app.js')).matchAll(/history\.(?:push|replace)State\([^,]+, '', ([^;]*)\);/g)];
  assert.ok(writes.length >= 4, `only ${writes.length} writes found`);
  for (const [call, address] of writes) assert.match(address, /^(`\$\{location\.pathname\}|new URL\()/, call);
});

test('every element app.js asks for by its id is in index.html', () => {
  const html = read('index.html');
  const ids = new Set([...withoutComments(read('app.js')).matchAll(/\$\('([^']+)'\)/g)].map((match) => match[1]));
  assert.ok(ids.size > 10, 'the ids were not found in app.js');
  for (const id of ids) assert.ok(html.includes(` id="${id}"`), `app.js asks for #${id}, which is not in index.html`);
});

// Back goes to what was open before, one step (#188, #190). What is opened
// next gets an address of its own once the server has answered (showAddress
// in loadSelection), and what closes a board, or opens a line or a trip after
// it, leaves the board's address as it was: only a board that changes in
// place (its button, its edge, its stops) writes it anew.
test('what is opened or closed after a board or a vehicle on the map leaves a step back to what was open', () => {
  const app = withoutComments(read('app.js'));
  // (and where details the page holds, or an address it could not ask about, take its place without a connection, or one that names nothing now)
  assert.deepEqual(app.match(/setBoard\(null\b[^)]*\)/g), Array(5).fill('setBoard(null, false)'));
  // (the next address has a board where one is shown, not where the address before had one; and the lines chosen of a stop that is open, #164)
  // (with the name of the details it was opened from, where it was, for the way back to them; and of a list from a trip's arrival, that, #428)
  assert.match(app, /history\[step\]\(from \|\| Object\.keys\(more\)\.length \? \{ \.\.\.\(from \? \{ from \} : \{\}\), \.\.\.\(fromStop \? \{ fromStop \} : \{\}\), \.\.\.more \} : null, '', new URL\(`\$\{path\}\$\{boardQuery\(location\.search, state\.board, state\.extra, state\.lines, whenIn\(state\.selection\)\)\}`/);
  // (a vehicle chosen on the map goes straight to its trip, not by the map alone)
  const click = app.slice(app.indexOf("map.on('click'"));
  assert.doesNotMatch(click.slice(0, click.indexOf('});')), /showAddress/);
});

test('the dialog that says how it works is named by its heading, in the words of the button that opens it', () => {
  const html = read('index.html');
  const heading = /<dialog [^>]*aria-labelledby="([^"]+)"/.exec(html)[1];
  assert.match(html, new RegExp(`<h2 id="${heading}" data-i18n="about.title">`));
  assert.match(html, /<button [^>]*id="about-open"[^>]*data-i18n="about.title">/);
});

// Light or dark is the visitor's choice or else the device's scheme, and
// first.js is the one place that decides it.
test('the colour scheme is put on the page first, and the style sheet follows it alone', () => {
  const html = read('index.html');
  const script = html.indexOf('<script src="first.js"></script>');
  assert.ok(script > 0, 'index.html loads first.js as a script that is waited for');
  assert.ok(script < html.indexOf('<link rel="stylesheet"'), 'first.js comes before the style sheets');
  // (a media query would follow the device whatever the visitor chose)
  assert.doesNotMatch(read('style.css'), /prefers-color-scheme/);
  assert.match(read('style.css'), /^:root\[data-theme="dark"\] \{$/m);
  // the choices in the settings are the ones the script knows
  const choices = [...html.matchAll(/\sdata-theme-choice="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(choices, arrayIn(read('app.js'), 'THEMES'));
  // what app.js stores is what first.js reads
  assert.match(read('app.js'), /saveSetting\('theme', /);

  assert.equal(firstScript().theme, 'light');
  assert.equal(firstScript({ dark: true }).theme, 'dark');
  assert.equal(firstScript({ dark: true, stored: { 'netnou.theme': '"light"' } }).theme, 'light');
  assert.equal(firstScript({ stored: { 'netnou.theme': '"dark"' } }).theme, 'dark');
  assert.equal(firstScript({ dark: true, stored: { 'netnou.theme': '"auto"' } }).theme, 'dark');
  // (written by another version of the page, or not to be read at all)
  assert.equal(firstScript({ dark: true, stored: { 'netnou.theme': 'dark{' } }).theme, 'dark');
  assert.equal(firstScript({ dark: true, blocked: true }).theme, 'dark');
  // a display has its scheme from its address, whatever is stored
  assert.equal(firstScript({ search: '?display&theme=dark', stored: { 'netnou.theme': '"light"' } }).theme, 'dark');
  assert.equal(firstScript({ search: '?display=fixed', dark: true, stored: { 'netnou.theme': '"light"' } }).theme, 'dark');
});

// The header card is in the page as most visitors get it, and shows before
// the scripts have run where it is what this visitor gets (first.js). For
// that the page, its style sheet and its scripts have to agree on what the
// card is like as it comes.
test('the header card comes as most visitors get it', () => {
  const html = read('index.html');
  const css = read('style.css');
  const app = read('app.js');
  const card = /<header class="card controls" id="controls">[\s\S]*?<\/header>/.exec(html)?.[0];
  assert.ok(card, 'the header card was not found, or is hidden by an attribute of its own');
  // out of sight until a script says that it is what the visitor gets
  assert.ok(css.includes(':root:not([data-controls]) .controls { display: none; }'));
  assert.match(read('first.js'), /root\.dataset\.controls = 'shown'/);
  assert.match(app, /document\.documentElement\.dataset\.controls = 'shown'/);

  // a chip for every mode, switched on, in its colour and with its name, its
  // count left to the script (#289: none is 0 before it runs); those
  // of the kinds that only some timetables have are hidden until the server
  // shows them (test/page.test.js)
  const modes = arrayIn(app, 'MODES');
  const chips = [...card.matchAll(/<button type="button" class="chip" data-mode="([a-z]+)" aria-pressed="true"( hidden)?><span class="swatch"><\/span><span class="name" data-i18n="mode\.([a-z]+)">[^<]+<\/span><span class="count"><\/span><\/button>/g)];
  assert.deepEqual(chips.map(([, mode]) => mode), modes);
  assert.deepEqual(chips.filter(([, , hidden]) => hidden).map(([, mode]) => mode), ['coach', 'ferry', 'cable', 'other']);
  assert.equal(card.match(/class="chip"/g).length, modes.length);
  for (const [, mode, , key] of chips) {
    assert.equal(key, mode);
    assert.ok(css.includes(`.chip[data-mode="${mode}"] { --chip-color: var(--mode-${mode}); }`), `the colour of the chip of ${mode}`);
  }
  // the delays as numbers on vehicles coloured by kind, as the settings have it first (#220), and so without the legend of the delays
  assert.match(card, /<button type="button" data-delays-choice="number" aria-pressed="true"/);
  assert.match(card, /<button type="button" data-delays-choice="color" aria-pressed="false"/);
  assert.match(card, /<button type="button" data-delays-choice="off" aria-pressed="false"/);
  assert.match(card, /<ul class="legend" id="delay-legend" hidden><\/ul>/);
  // of the arrows of the row of chips the one at its end, where the row goes on
  assert.match(card, /<button type="button" class="chips-more back" id="modes-back" [^>]*\shidden>/);
  assert.match(card, /<button type="button" class="chips-more" id="modes-on" [^>]*"true">/);
  // an icon wherever the card has one; the server draws them (test/page.test.js)
  for (const part of ['id="search-open"', 'id="display-toggle"', 'id="settings-open"', 'class="search-sign"']) assert.match(card, new RegExp(`<[a-z]+ [^>]*${part}[^>]*\\sdata-icon="mdi\\w+"|<[a-z]+ [^>]*\\sdata-icon="mdi\\w+"[^>]*${part}`), part);
  // (an element that asks for an icon is empty: the icon is all it holds)
  assert.equal(html.match(/\sdata-icon="[^"]*"[^>]*><\//g).length, html.match(/\sdata-icon=/g).length);
});

test('the header card shows at once where the page came as this visitor gets it', () => {
  const shown = (situation) => firstScript(situation).controls === 'shown';
  // the language of the page is the visitor's: picked as i18n.js picks it
  const browsers = [[], ['xx'], ['de-DE', 'en'], ['en-US'], ['xx-XX', 'de-AT', 'en'], ['EN-gb', 'de'], ['fr', 'en', 'de']];
  // (of the languages three, whatever there are: the situations grow with the cube of their number)
  const some = ['de', 'en', 'fr'];
  assert.ok(some.every((code) => codes.includes(code)));
  for (const lang of some) {
    for (const browser of browsers) {
      for (const stored of [null, ...some, 'xx']) {
        for (const asked of [null, ...some, 'xx', '']) {
          const situation = { lang, browser, stored: stored === null ? {} : { 'netnou.lang': stored }, search: asked === null ? '' : `?lang=${asked}` };
          assert.equal(shown(situation), pickLanguage(stored, browser, asked, lang) === lang, JSON.stringify(situation));
        }
      }
    }
  }
  // (the page keeps the language it was sent in, #287: the server picked it from the languages the browser named with its request)
  assert.ok(shown({ lang: 'de', browser: ['de-DE'] }));
  assert.ok(shown({ lang: 'de', browser: ['en-US'] }));
  assert.ok(!shown({ lang: 'de', browser: ['en-US'], stored: { 'netnou.lang': 'en' } }));
  // (a browser of no language the page has gets English)
  assert.ok(shown({ lang: 'en', browser: ['xx'] }));
  // (a browser that keeps nothing has chosen nothing)
  assert.ok(shown({ lang: 'de', browser: ['de'], blocked: true }));
  assert.ok(shown({ lang: 'en', browser: ['de'], blocked: true }));
  // the key the choice of a language is kept under
  assert.match(read('i18n.js'), /^const STORAGE_KEY = 'netnou\.lang';$/m);

  // a display is the page without most of the card
  assert.ok(!shown({ search: '?display' }));
  assert.ok(!shown({ search: '?display=fixed&lang=en' }));
  // modes switched off and colours by delay change the card: read as app.js reads them
  assert.ok(!shown({ stored: { 'netnou.colorBy': '"delay"' } }));
  assert.ok(shown({ stored: { 'netnou.colorBy': '"mode"' } }));
  assert.ok(!shown({ stored: { 'netnou.hiddenModes': '["bus"]' } }));
  assert.ok(shown({ stored: { 'netnou.hiddenModes': '[]' } }));
  // (not what the page stored: app.js takes the card as it comes then, too)
  assert.ok(shown({ stored: { 'netnou.colorBy': 'delay', 'netnou.hiddenModes': '{"bus":1}' } }));
  assert.ok(shown({ stored: { 'netnou.hiddenModes': 'bus,tram' } }));
  assert.match(read('app.js'), /loadSetting\('colorBy', 'mode'\) === 'delay'/);
  assert.match(read('app.js'), /loadSetting\('hiddenModes', \[\]\)/);
  // what does not show in the card leaves it as it comes
  assert.ok(shown({ dark: true, stored: { 'netnou.theme': '"dark"', 'netnou.flags': 'false', 'netnou.view': '{"lat":49.4,"lon":11,"zoom":14}' } }));
});

// The script puts the title and the description of the page into the visitor's
// language. Where the operator has words of their own for them (NETNOU_SITE_TITLE,
// NETNOU_SITE_DESCRIPTION), the server sends those and tells the script of them with
// the area, by language; the script has to take them, or a search engine,
// which runs it, reads the page's own words after all.
test('the script takes a title and a description of the operator\'s own for the visitor\'s language', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /pageTitle = area\.siteTitle\[language\] \?\? page\.title;/);
  assert.match(app, /querySelector\('meta\[name="description"\]'\)\.content = withPlainMarks\(area\.siteDescription\[language\] \?\? page\.description\);/);
  // (and nowhere else does it set either: the title is that, or the one of the stop, the line or the trip whose address the page
  // is at, #37, also where the page opened them with the answer it was sent with before it knew this, #333; the page's own
  // where its address names nothing now, #362; and that of a connection with each answer, by its times of now, #430; and the list of those kept its own name, #476)
  assert.deepEqual(app.match(/document\.title = [^;]+;/g), ['document.title = withPlainMarks(title ?? pageTitle);', 'document.title = withPlainMarks(pageTitle);', 'document.title = withPlainMarks(detailsTitle({ ...selection, data }));', "document.title = withPlainMarks(`${t('saved.title')} – ${siteName}`);", 'document.title = withPlainMarks(here() && open?.data && !open.left && open.path === here() ? detailsTitle(open) : pageTitle);']);
  assert.equal(app.match(/meta\[name="description"\]/g).length, 1);
});

// A pragmatic check, not a proof: it reads the string literals of app.js and
// knows nothing about where they end up.
test('app.js has no text for visitors of its own', () => {
  const source = read('app.js');
  // Literals of several words that are not text; what stands before them says so.
  const NOT_TEXT = [
    /console\.\w+\($/, /new Error\($/, // said to developers, in English
    /\bclass: $/, // class names
    /\.on\($/, // event names
    /\.font = $/, // a canvas font
  ];
  // Where a literal is written out as it is.
  const SINKS = /(\.textContent = |\btext: |\btitle: |'aria-label': |showBanner\(|showNote\(|\.fillText\()$/;
  const nonAsciiLetter = (text) => [...text].some((char) => char > '\x7f' && /\p{L}/u.test(char));

  let literals = 0;
  for (const match of source.matchAll(TOKEN)) {
    if (match[0].startsWith('/')) continue; // a comment
    const before = source.slice(0, match.index);
    const where = `app.js:${before.split('\n').length}: ${match[0]}`;
    // (what a template literal computes is not a literal)
    const literal = match[0].slice(1, -1).replace(/\$\{[^}]*\}/g, '');
    literals++;
    if (SINKS.test(before)) assert.doesNotMatch(literal, /\p{L}/u, `${where} – text belongs in locales/`);
    if (NOT_TEXT.some((context) => context.test(before))) continue;
    assert.ok(!/\p{L}{2,}\s+\p{L}{2,}/u.test(literal) && !nonAsciiLetter(literal), `${where} – text belongs in locales/`);
  }
  assert.ok(literals > 100, 'the literals of app.js were not found');
});

test('the mode ids of the server, the page, the style sheet and the texts are the same', () => {
  const app = read('app.js');
  const expected = MODES.toSorted();
  assert.deepEqual(arrayIn(app, 'DRAW_ORDER').sort(), expected, 'DRAW_ORDER in app.js');
  assert.deepEqual([...new Set([...read('style.css').matchAll(/^\s*--mode-([a-z]+):/gm)].map((match) => match[1]))].sort(), expected, '--mode-* in style.css');
  assert.deepEqual(Object.keys(en).filter((key) => key.startsWith('mode.')).map((key) => key.slice('mode.'.length)).sort(), expected, 'mode.* in locales/en.js');
  assert.deepEqual(Object.keys(en).filter((key) => key.startsWith('address.kind.')).map((key) => key.slice('address.kind.'.length)).sort(), expected, 'address.kind.* in locales/en.js');
  // (each with the short name its badges have where a stop has a name in two kinds)
  assert.deepEqual(Object.keys(en).filter((key) => key.startsWith('badge.kind.')).map((key) => key.slice('badge.kind.'.length)).sort(), expected, 'badge.kind.* in locales/en.js');
  // (in the order of the server wherever the page lists them all: choices, addresses and answers go by it)
  for (const [file, name] of [['app.js', 'MODES'], ['panel.js', 'KINDS'], ['address.js', 'KINDS'], ['choice.js', 'KINDS']]) assert.deepEqual(arrayIn(read(file), name), MODES, `${name} in ${file}`);
  assert.deepEqual(arrayIn(read('nearby.js'), 'NAMED_BY').sort(), expected, 'NAMED_BY in nearby.js');
  // Each has its colour wherever one has that by its kind: a chip, a badge, the rail of a line and of a trip, a vehicle on it, the sign of a stop and its ring.
  // ("other" is the colour these have without a rule)
  for (const [selector, property] of [['.chip', '--chip-color'], ['.badge', '--badge-color'], ['.track', '--rail'], ['.line-stops', '--rail'], ['.line-timetable', '--rail'], ['.line-vehicle', '--sign'], ['.stop-sign circle', 'fill'], ['.stop-ring .share', 'fill']]) {
    for (const mode of MODES.filter((one) => one !== 'other')) assert.match(read('style.css'), new RegExp(`${selector.replaceAll('.', '\\.')}\\[data-mode="${mode}"\\][^{}]*\\{ ${property}: var\\(--mode-${mode}\\); \\}`), `${selector} of ${mode}`);
  }
  for (const mode of arrayIn(read('stops.js'), 'RAIL_MODES')) assert.ok(MODES.includes(mode), `${mode} in RAIL_MODES of stops.js`);
});

// The button for the visitor's own position is the page's, its icons are the
// library's: an update of the library that renames them would leave it blank.
test('the classes app.js borrows from the map library are in its style sheet', () => {
  const css = read('vendor/maplibre-gl/maplibre-gl.css');
  const borrowed = new Set(read('app.js').match(/\bmaplibregl-[a-z-]+/g));
  assert.ok(borrowed.size > 0, 'the classes were not found in app.js');
  for (const name of borrowed) assert.match(css, new RegExp(`\\.${name}(?![\\w-])`), `.${name} is not in the style sheet of MapLibre`);
});

// MapLibre fades nothing in while it loads its first style. A style given at
// the start, even an empty one, would be that first one: the map of the area
// would come after it and be drawn frame after frame while its tiles arrive.
test('the map starts without a style, and raster tiles do not fade in', () => {
  const app = withoutComments(read('app.js'));
  const options = /new MapLibreMap\(\{([\s\S]*?)\n {2}\}\);/.exec(app);
  assert.ok(options, 'the options of the map were not found in app.js');
  assert.doesNotMatch(options[1], /^\s*style:/m, 'the map is created with a style');
  assert.match(app, /'raster-fade-duration': 0/);
});

// The page keeps nothing moving that has it paint anew at every frame: an
// animation of a shadow did so for as long as the page was open, on top of
// the frames the map and the vehicles need. The browser animates size,
// place and opacity by itself.
// WCAG 1.4.3: a delay is small text, 4.5:1 against the ground of the details and against the grey of a row under the
// pointer, in both themes (the colours of the map, under white letters, are others: #215)
test('delays as text hold 4.5:1 on the ground and on a row under the pointer, light and dark', () => {
  const css = read('style.css');
  const block = (selector) => css.slice(css.indexOf(`${selector} {`), css.indexOf('\n}', css.indexOf(`${selector} {`)));
  const tokens = (text) => Object.fromEntries([...text.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)].map((match) => [match[1], match[2]]));
  const light = tokens(block(':root'));
  const dark = { ...light, ...tokens(block(':root[data-theme="dark"]')) };
  const lum = (hex) => {
    const [r, g, b] = hex.slice(1).match(/../g).map((part) => parseInt(part, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  for (const [theme, set] of [['light', light], ['dark', dark]]) {
    for (const kind of ['early', 'ok', 'major', 'severe']) {
      const text = set[`delay-${kind}-text`];
      assert.ok(text, `--delay-${kind}-text in ${theme}`);
      for (const ground of ['bg', 'bg-subtle']) assert.ok(ratio(text, set[ground]) >= 4.5, `${theme} ${kind} on --${ground}: ${ratio(text, set[ground]).toFixed(2)}`);
    }
  }
});

test('the style sheet animates only transform and opacity', () => {
  const css = read('style.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const keyframes = [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)];
  // (every one of them read, whether there are any: the sheet has had none since the card's live dot went)
  assert.equal(keyframes.length, (css.match(/@keyframes/g) ?? []).length, 'an @keyframes that was not read');
  for (const [, name, body] of keyframes) {
    for (const [, property] of body.matchAll(/([\w-]+)\s*:/g)) assert.ok(['transform', 'opacity'].includes(property), `@keyframes ${name} animates ${property}`);
  }
});

// Between two frames of the canvas the page waits with a timer (nextFrame in
// app.js), as long as quietMs where nothing moves. Something that changes
// what the canvas shows has to say so through askDraw, which cuts the wait
// short: drawAsked set by itself would wait for the timer.
test('what asks for the canvas to be drawn anew wakes the frames', () => {
  const app = withoutComments(read('app.js'));
  assert.deepEqual(app.match(/\bdrawAsked = true\b/g), ['drawAsked = true', 'drawAsked = true'], 'drawAsked = true outside its declaration and askDraw');
  assert.match(app, /function askDraw\(\) \{\s*drawAsked = true;\s*nextFrame\(\);\s*\}/);
  // (the hand of the clock has frames of its own, for as long as it moves: nothing of the map is drawn for it)
  const [before, hand, after] = app.split(/(?=function moveHand\()|(?=function stopHand\()/);
  assert.equal(hand.match(/requestAnimationFrame\(glideHand\)/g).length, 2);
  assert.deepEqual((before + after).match(/requestAnimationFrame\(/g), ['requestAnimationFrame('], 'requestAnimationFrame outside nextFrame');
});

// ('xx' stands for a language the page does not have, whatever is added to it)
test('the language is the stored choice, else the one the address asks for, else the one the page was sent in, else the first of the browser that exists, else English', () => {
  // (#287: a page sent in the main language to whoever named none, as a search engine, stays in it in a browser of another language)
  assert.equal(pickLanguage(null, ['en-US'], null, 'de'), 'de');
  assert.equal(pickLanguage(null, ['en-US'], 'en', 'de'), 'en');
  assert.equal(pickLanguage('en', ['de-DE'], null, 'de'), 'en');
  assert.equal(pickLanguage(null, ['de-DE'], null, 'xx'), 'de');
  assert.equal(pickLanguage('de', ['en-US']), 'de');
  assert.equal(pickLanguage('en', ['de-DE']), 'en');
  assert.equal(pickLanguage(null, ['xx-XX', 'de-AT', 'en']), 'de');
  assert.equal(pickLanguage(null, ['en-GB', 'de']), 'en');
  assert.equal(pickLanguage('xx', ['DE-de']), 'de'); // stored by another version of the page
  assert.equal(pickLanguage(null, ['xx']), 'en');
  assert.equal(pickLanguage(null, []), 'en');
});

test('a browser that names a language by a second or older code gets it', () => {
  // (Norwegian Bokmål as Norwegian: no-NO, as browsers in Norway mostly ask)
  assert.equal(pickLanguage(null, ['no-NO', 'en']), 'nb');
  assert.equal(pickLanguage(null, ['nb-NO']), 'nb');
  // (the others where their language is one of the page)
  const codes = LANGUAGES.map(([code]) => code);
  for (const [second, code] of [['tl', 'fil'], ['iw', 'he'], ['in', 'id']]) assert.equal(pickLanguage(null, [`${second}-XX`]), codes.includes(code) ? code : 'en');
  assert.equal(languageFor('no,en;q=0.5', 'de'), 'nb');
});

// The list of languages behind the gear (#392): the visitor's first, then the
// others in one order whatever the page's language, each findable by any of
// its names.
test('the list of languages puts yours first, then the others in the order of their own names', () => {
  const codes = ['bs', 'de', 'en', 'fr', 'nb', 'el', 'ru'];
  assert.deepEqual(languageOrder('el', ['en-US', 'de', 'xx'], codes), { yours: ['el', 'en', 'de'], more: ['bs', 'fr', 'nb', 'ru'] });
  // (a browser that names Norwegian by no, and the language in use first even where the browser asks for it later)
  assert.deepEqual(languageOrder('de', ['no-NO', 'de'], codes), { yours: ['de', 'nb'], more: ['bs', 'en', 'fr', 'el', 'ru'] });
  assert.deepEqual(languageOrder('en', [], codes).yours, ['en']);
  // the order of the others is that of LANGUAGES, the same in every language of the page
  assert.deepEqual(languageOrder('en', []).more, LANGUAGES.map(([code]) => code).filter((code) => code !== 'en'));
});

test('a row says a language\'s name in the page\'s language below its own, as a name standing alone, where that differs', () => {
  assert.equal(secondName('de', 'Deutsch', 'en'), 'German');
  assert.equal(secondName('de', 'Deutsch', 'fr'), 'Allemand');
  assert.equal(secondName('en', 'English', 'en'), null);
  assert.equal(secondName('de', 'Deutsch', 'de'), null);
  assert.equal(nameAlone('el', 'fr'), 'Grec');
});

test('the search finds a language by its own name, its name in the page\'s, the browser\'s or English, its code or a common spelling, without accents', () => {
  const found = (code, own, typed, context = { page: 'en', preferred: ['en-US'] }) => languageFound(code, own, typed, context);
  // the owner's example: with the page in English, Deutsch and German both find German
  assert.ok(found('de', 'Deutsch', 'Deutsch'));
  assert.ok(found('de', 'Deutsch', 'germ'));
  assert.ok(!found('fr', 'Français', 'germ'));
  // (in the browser's languages besides: a page in Greek, a browser in French)
  assert.ok(found('de', 'Deutsch', 'allemand', { page: 'el', preferred: ['fr-FR'] }));
  assert.ok(!found('de', 'Deutsch', 'allemand', { page: 'el', preferred: ['ru'] }));
  // (in English on every page, the code and its second codes, common spellings, accents and capitals as they come)
  assert.ok(found('el', 'Ελληνικά', 'greek', { page: 'ru', preferred: ['ru'] }));
  assert.ok(found('nb', 'Norsk', 'no'));
  assert.ok(found('sr', 'Српски', 'srpski'));
  assert.ok(found('el', 'Ελληνικά', 'ellinika'));
  assert.ok(found('es', 'Español', 'ESPANOL'));
  assert.ok(found('cs', 'Čeština', 'cestina'));
  assert.ok(found('es', 'Español', 'castellano'));
  assert.ok(found('nl', 'Nederlands', 'vlaams'));
  // (the start of any word, and of the whole name for what is typed with a space)
  assert.ok(found('id', 'Bahasa Indonesia', 'indo'));
  assert.ok(found('id', 'Bahasa Indonesia', 'bahasa ind'));
  assert.ok(!found('de', 'Deutsch', 'eutsch'));
  // nothing typed finds all
  assert.ok(found('fr', 'Français', '  '));
});

// Line numbers, platforms, delays and the signs have the digits 0–9; a time
// or a count beside them has them too, in every language.
test('numbers and times are written with the digits 0–9 in every language', () => {
  assert.equal(plainLocale('pt-PT'), 'pt-PT-u-ca-gregory-nu-latn');
  assert.equal(plainLocale('not a tag!'), 'not a tag!');
  // (Bengali and Marathi would write their own digits: "১:৩৬ PM")
  for (const code of ['bn', 'mr']) assert.match(new Intl.DateTimeFormat(plainLocale(code), { timeStyle: 'short', timeZone: 'UTC' }).format(Date.UTC(2026, 0, 1, 13, 36)), /^1:36\sPM$/);
  const mr = textsIn('mr', { 'address.stops': { one: '{count} थांबा', other: '{count} थांबे' } });
  assert.equal(t('address.stops', { count: 1234 }, mr), '1,234 थांबे');
});

// Right to left (docs/translating.md): what is filled into a sentence stays
// whole, by the language of the texts and only there.
test('a value in a text written right to left is isolated, and in any other text left as it is', () => {
  const ar = textsIn('ar', { from: 'من {stop} الساعة {time}', count: { other: '{count} خطوط' } });
  const de = textsIn('de', { from: 'Ab {stop} um {time}' });
  assert.equal(t('from', { stop: 'Halle (Saale) Hbf', time: '13:39' }, ar), 'من \u2068Halle (Saale) Hbf\u2069 الساعة \u206813:39\u2069');
  assert.equal(t('count', { count: 12 }, ar), '\u206812\u2069 خطوط');
  assert.equal(t('from', { stop: 'Halle (Saale) Hbf', time: '13:39' }, de), 'Ab Halle (Saale) Hbf um 13:39');
  // (a placeholder without a value stays as it was)
  assert.equal(t('from', {}, ar), 'من {stop} الساعة {time}');
  assert.equal(withoutIsolates(t('count', { count: 12 }, ar)), '12 خطوط');
  // (a value that is itself made of values alone has no letter to tell its direction by: it stays right to left)
  const pair = textsIn('ar', { pair: '{day}، {time}', when: 'منذ {at}' });
  assert.equal(t('when', { at: t('pair', { day: 'Mo', time: '13:37' }, pair) }, pair), 'منذ \u2067\u2068Mo\u2069، \u206813:37\u2069\u2069');
});

test('the files of the languages hold no marks of direction: t() and the page set them', async () => {
  for (const code of RIGHT_TO_LEFT_CODES) {
    const { default: texts } = await import(new URL(`locales/${code}.js`, publicDir));
    assert.equal(textDirection(code), 'rtl', code);
    for (const [key, text] of Object.entries(texts)) assert.doesNotMatch(JSON.stringify(text), /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/, `${code} ${key}`);
  }
  for (const code of codes.filter((one) => !RIGHT_TO_LEFT_CODES.includes(one))) assert.equal(textDirection(code), 'ltr', code);
});

test('lists the code joins take the comma of the language, and ranges of times stay readable', () => {
  for (const code of ['ar', 'fa', 'ur']) assert.equal(commaOf(code), '، ');
  for (const code of ['he', 'de', 'en', undefined]) assert.equal(commaOf(code), ', ');
  assert.equal(timeRange('05:13', '23:40', 'de'), '05:13–23:40');
  // (digits, and a Latin AM or PM, left to right as a whole; the letters of the language read from the right, each end whole)
  assert.equal(timeRange('05:13', '23:40', 'he'), '\u206605:13–23:40\u2069');
  assert.equal(timeRange('4:51 AM', '0:57 AM', 'ur'), '\u20664:51 AM–0:57 AM\u2069');
  assert.equal(timeRange('5', '7', 'ur', ' AM'), '\u20665–7 AM\u2069');
  assert.equal(timeRange('4:51 ص', '12:57 ص', 'ar'), '\u2067\u20684:51 ص\u2069–\u206812:57 ص\u2069\u2069');
  assert.equal(timeRange('5', '7', 'ar', ' م'), '\u2067\u20685\u2069–\u20687\u2069 م\u2069');
});

test('first.js puts the direction of the language on before the first paint, from what the server says', () => {
  // (a language chosen in the page, which the server did not send it in: either way round)
  assert.equal(firstRoot({ lang: 'de', stored: { 'netnou.lang': 'ar' } }).dir, 'rtl');
  assert.equal(firstRoot({ lang: 'ar', stored: { 'netnou.lang': 'de' } }).dir, 'ltr');
  assert.equal(firstRoot({ lang: 'en', search: '?lang=he' }).dir, 'rtl');
  // (as it came where the language is that of the page)
  assert.equal(firstRoot({ lang: 'fa' }).dir, 'rtl');
  assert.equal(firstRoot({ lang: 'de' }).dir, 'ltr');
  assert.doesNotMatch(read('first.js'), /'ar'|'he'|'fa'|'ur'/, 'first.js holds no list of its own');
});

test('the map does not mirror: it stays left to right in a page that is, and the page says so once', () => {
  assert.match(read('index.html'), /<div id="map" dir="ltr"/);
  // (what the logical rules cannot say is in the one block at the end of the style sheet)
  const css = read('style.css');
  assert.ok(css.indexOf(':root[dir="rtl"] .delay { direction: ltr;') > css.indexOf('---------- right to left ----------'));
  assert.match(css, /:root\[dir="rtl"\]\[data-board=""\] #map \{ right: 0; left: var\(--board\); \}/);
});

// The server writes pages in every language with one t(), whose own plural
// rules and numbers are those of the page it runs in (English on the server).
test('texts of another language than the page\'s take that language\'s plural forms and numbers', () => {
  const stops = { one: '{count} остановка', few: '{count} остановки', many: '{count} остановок', other: '{count} остановки' };
  const ru = textsIn('ru', { 'address.stops': stops });
  assert.equal(t('address.stops', { count: 3 }, ru), '3 остановки');
  assert.equal(t('address.stops', { count: 5 }, ru), '5 остановок');
  assert.equal(t('address.stops', { count: 21 }, ru), '21 остановка');
  assert.equal(t('address.stops', { count: 1234 }, ru), `${new Intl.NumberFormat('ru').format(1234)} остановки`);
  // (texts not marked with their language: by the rules of the page, as before)
  assert.equal(t('address.stops', { count: 3 }, { 'address.stops': stops }), '3 остановки');
  assert.equal(t('address.stops', { count: 5 }, { 'address.stops': stops }), '5 остановки');
});

// ?lang=de is how a search engine, whose browser speaks English, reads the page in German.
test('an address that asks for a language gets it, unless the visitor chose one themselves', () => {
  assert.equal(pickLanguage(null, ['en-US'], 'de'), 'de');
  assert.equal(pickLanguage(null, [], 'de'), 'de');
  assert.equal(pickLanguage('en', ['de-DE'], 'de'), 'en');
  assert.equal(pickLanguage(null, ['de-DE'], 'xx'), 'de');
  assert.equal(pickLanguage(null, ['de-DE'], ''), 'de');
  assert.equal(pickLanguage(null, ['xx'], null), 'en');
});

// A link to the English page opened by a German browser (#287): the page
// offers German, in German. Not where the visitor chose a language, and not
// where the address names none or one there is not: the page is then in the
// browser's language already, or the browser's is not here at all.
test('the page offers the browser\'s language where the address asks for another one, unless one was chosen', async () => {
  assert.equal(languageToOffer(null, ['de-DE', 'en'], 'en'), 'de');
  assert.equal(languageToOffer(null, ['xx', 'en-GB'], 'de'), 'en');
  assert.equal(languageToOffer(null, ['de-AT'], 'de'), null);
  assert.equal(languageToOffer('en', ['de-DE'], 'en'), null);
  assert.equal(languageToOffer('de', ['de-DE'], 'en'), null);
  assert.equal(languageToOffer('xx', ['de-DE'], 'en'), 'de'); // stored by another version of the page
  assert.equal(languageToOffer(null, ['de-DE'], null), null);
  assert.equal(languageToOffer(null, ['de-DE'], 'xx'), null);
  assert.equal(languageToOffer(null, ['xx-XX'], 'de'), null);
  assert.equal(languageToOffer(null, [], 'de'), null);
  // (in the language it offers, whatever the page is in)
  await loadLanguage('en', []);
  for (const [code] of LANGUAGES) {
    const texts = await textsOf(code);
    for (const key of ['offer.text', 'offer.switch', 'offer.never', 'panel.close']) assert.ok(texts[key], `${code}: ${key}`);
  }
  assert.equal(t('offer.switch', {}, await textsOf('de')), 'Zu Deutsch wechseln');
  assert.equal(t('offer.switch'), 'Switch to English');
});

// The server writes the title and the description into the page in the
// language it picks by the browser's languages or the address; a language
// chosen with the picker is kept in the browser, and the server knows nothing
// of it. Where that is another, the page writes its own (#195); else it keeps
// the server's, which says more of a line, and is what a search engine reads.
test('the page writes a title of its own where the visitor chose another language than the server wrote it in', async () => {
  await loadLanguage('en', ['de-DE']);
  assert.ok(sentInAnother('de'));
  assert.ok(!sentInAnother('en'));
  await loadLanguage('en', ['en-GB'], 'de');
  assert.ok(sentInAnother('de'));
  // without a choice, also where the page is in another language than the server's: a browser that names none gets the instance's main one from the server
  await loadLanguage(null, ['de-DE']);
  assert.ok(!sentInAnother('de'));
  await loadLanguage(null, ['en-US']);
  assert.ok(!sentInAnother('de'));
  await loadLanguage('xx', ['en-US']);
  assert.ok(!sentInAnother('de'));
  assert.match(withoutComments(read('app.js')), /let servedAt = sentInAnother\(\) \|\| KEPT \? null : here\(\);/);
});

test('what the page is called and says about itself, with and without the name of its area', async () => {
  const de = (await import(new URL('locales/de.js', publicDir))).default;
  await loadLanguage('en', []);
  assert.deepEqual(pageTexts('Testland'), { title: 'Live map of public transport: Testland – Netnou', description: en['page.descriptionIn'].replace('{area}', 'Testland') });
  assert.deepEqual(pageTexts(''), { title: 'Live map of public transport – Netnou', description: en['page.description'] });
  // in another language than the visitor's, as the server asks for it
  assert.deepEqual(pageTexts('Testland', de), { title: 'ÖPNV-Live-Karte: Testland – Netnou', description: de['page.descriptionIn'].replace('{area}', 'Testland') });
  // an instance with a name of its own
  assert.equal(pageTexts('Testland', de, 'Bus & Bahn live').title, 'ÖPNV-Live-Karte: Testland – Bus & Bahn live');
  assert.equal(pageTexts('', undefined, 'Bus & Bahn live').title, 'Live map of public transport – Bus & Bahn live');
  assert.equal(t('page.title', {}, de), 'ÖPNV-Live-Karte');
  assert.equal(t('page.title'), 'Live map of public transport');
});

test('the name of a month alone is the one it has beside its year', async () => {
  const february = Date.UTC(2027, 1, 15, 12) / 1000;
  const names = [];
  // (alone Intl has the Greek one as in "15 of February"; and those that are numbers beside the year are written as months)
  for (const code of ['de', 'el', 'cs', 'fr', 'ja', 'zh', 'ko', 'ku']) { await loadLanguage(code, [code]); names.push(formatMonthName(february)); }
  await loadLanguage(null, ['en-US']);
  assert.deepEqual(names, ['Februar', 'Φεβρουάριος', 'únor', 'février', '2月', '2月', '2월', 'sibat']);
});

test('texts with placeholders and plural forms, numbers and times in the language', async () => {
  const de = (await import(new URL('locales/de.js', publicDir))).default;
  const plain = (text) => text.replace(/\s/g, ' '); // newer ICU data puts a narrow no-break space before AM

  assert.equal(await loadLanguage('de', ['en-US']), 'de');
  assert.equal(t('line.vehicles', { count: 1 }), de['line.vehicles'].one.replace('{count}', '1'));
  assert.equal(t('line.vehicles', { count: 1234 }), de['line.vehicles'].other.replace('{count}', '1.234'));
  assert.equal(t('trip.source', { source: 'VAG' }), de['trip.source'].replace('{source}', 'VAG'));
  assert.equal(t('trip.source'), de['trip.source']); // nothing to put in: the placeholder stays
  assert.equal(t('no.such.key'), 'no.such.key');
  // the clocks of the area, not of the visitor
  setTimeZone('Europe/Berlin');
  assert.equal(formatTime(0), '01:00');
  setTimeZone('America/New_York');
  assert.equal(formatTime(0), '19:00');

  assert.equal(await loadLanguage(null, ['xx', 'en-US', 'de']), 'en');
  assert.equal(t('line.vehicles', { count: 1 }), en['line.vehicles'].one.replace('{count}', '1'));
  assert.equal(t('line.vehicles', { count: 1234 }), en['line.vehicles'].other.replace('{count}', '1,234'));
  assert.equal(formatNumber(1234), '1,234');
  assert.equal(plain(formatTime(0)), '7:00 PM');
  setTimeZone('Europe/Berlin');
  assert.equal(plain(formatTime(0)), '1:00 AM');
  // the regional variant the browser asks for decides how times are written
  await loadLanguage('en', ['de', 'en-GB']);
  assert.equal(formatTime(0), '01:00');
});

test('a day to come is said as a heading: tomorrow, the weekday within a week, later its date (#430)', async () => {
  const at = (iso) => Date.parse(iso) / 1000;
  setTimeZone('Europe/Berlin');
  // (Tuesday, 17 November, 15:37 in Nürnberg)
  const now = at('2026-11-17T14:37:00Z');
  await loadLanguage('de', ['de-DE']);
  // (by the dates where the area is: 0:10 is tomorrow at 15:37, in 8 hours)
  assert.deepEqual(['2026-11-17T23:10:00Z', '2026-11-18T12:37:00Z', '2026-11-19T06:10:00Z', '2026-11-23T06:10:00Z', '2026-11-24T06:10:00Z'].map((iso) => formatDayAhead(at(iso), now)), ['morgen', 'morgen', 'Donnerstag', 'Montag', '24. November']);
  // (the night the clocks go back has 25 hours, and is one day)
  assert.equal(formatDayAhead(at('2026-10-25T22:37:00Z'), at('2026-10-24T12:37:00Z')), 'morgen');
  await loadLanguage('en', ['en-GB']);
  assert.deepEqual(['2026-11-18T12:37:00Z', '2026-11-19T06:10:00Z', '2026-11-24T06:10:00Z'].map((iso) => formatDayAhead(at(iso), now)), ['tomorrow', 'Thursday', '24 November']);
});

test('a time of another day than now is said with its day: yesterday, a weekday of the week before, earlier its date (#375)', async () => {
  const plain = (text) => text.replace(/\s/g, ' ');
  const at = (iso) => Date.parse(iso) / 1000;
  setTimeZone('Europe/Berlin');
  // (Tuesday, 17 November, 15:37 in Nürnberg)
  const now = at('2026-11-17T14:37:00Z');
  await loadLanguage('de', ['de-DE']);
  assert.equal(formatWhen(at('2026-11-17T12:37:00Z'), now), '13:37');
  assert.equal(formatWhen(at('2026-11-16T12:37:00Z'), now), 'gestern 13:37');
  assert.equal(formatWhen(at('2026-11-15T12:37:00Z'), now), 'Sonntag 13:37');
  assert.equal(formatWhen(at('2026-11-11T12:37:00Z'), now), 'Mittwoch 13:37');
  assert.equal(formatWhen(at('2026-11-10T12:37:00Z'), now), '10. November 13:37');
  // by the dates where the area is, not by 24 hours: 23:58 is yesterday's at 00:05, and today's at 23:59
  assert.equal(formatWhen(at('2026-11-16T22:58:00Z'), at('2026-11-16T23:05:00Z')), 'gestern 23:58');
  assert.equal(formatWhen(at('2026-11-16T22:58:00Z'), at('2026-11-16T22:59:00Z')), '23:58');
  // (the night the clocks go back has 25 hours, and is one day)
  assert.equal(formatWhen(at('2026-10-24T12:37:00Z'), at('2026-10-25T14:37:00Z')), 'gestern 14:37');
  // a time ahead of the page's clock, where the server's runs ahead: the time alone
  assert.equal(formatWhen(at('2026-11-17T15:37:00Z'), now), '16:37');
  // the note as it reads
  assert.equal(t('panel.offline', { time: formatWhen(at('2026-11-16T12:37:00Z'), now) }), 'Stand gestern 13:37 · offline');
  // in English, in the visitor's regional variant
  await loadLanguage('en', ['en-US']);
  assert.equal(plain(formatWhen(at('2026-11-16T12:37:00Z'), now)), 'yesterday, 1:37 PM');
  assert.equal(plain(formatWhen(at('2026-11-15T12:37:00Z'), now)), 'Sunday, 1:37 PM');
  assert.equal(plain(formatWhen(at('2026-11-10T12:37:00Z'), now)), 'November 10, 1:37 PM');
  await loadLanguage('en', ['de', 'en-GB']);
  assert.equal(formatWhen(at('2026-11-10T12:37:00Z'), now), '10 November, 13:37');
  // the start of a service day as the server counts it, also on the days the clocks change (a line's hours, panel.js)
  setServerZone('Europe/Berlin');
  for (const date of ['20261104', '20260329', '20261025', '20261026']) assert.equal(dayStartOf(date), serviceDayStart(date), date);
});

// The line "tomorrow" in a list of departures, where tomorrowAt in panel.js
// puts it. The list is in the order they leave:
// after midnight a train of the day before that leaves late is among those
// of today, and the next day begins with the first planned for it (#193).
test('the next day begins with the first departure planned for it, not with a late one of the day before', () => {
  const at = (time) => Date.parse(time) / 1000;
  const tomorrowAt = (time, planned) => panel.tomorrowAt(planned.map((when) => ({ planned: at(when) })), { day: dayOf, now: at(time) });
  setTimeZone('Europe/Berlin');
  // Sunday, ten past midnight: 00:17, 00:17, 23:25 of Saturday 56 minutes late, 00:34, 00:46
  const night = ['2026-10-18T00:17+02:00', '2026-10-18T00:17+02:00', '2026-10-17T23:25+02:00', '2026-10-18T00:34+02:00', '2026-10-18T00:46+02:00'];
  assert.equal(tomorrowAt('2026-10-18T00:10+02:00', night), -1);
  assert.equal(tomorrowAt('2026-10-18T00:10+02:00', [...night, '2026-10-19T00:05+02:00']), 5);
  // before midnight
  assert.equal(tomorrowAt('2026-10-17T23:50+02:00', ['2026-10-17T23:55+02:00', '2026-10-18T00:05+02:00']), 1);
  assert.equal(tomorrowAt('2026-10-17T23:50+02:00', ['2026-10-18T00:05+02:00']), 0);
  assert.equal(tomorrowAt('2026-10-17T23:50+02:00', ['2026-10-17T23:55+02:00']), -1);
});

// What makes the details of a stop its board is in their corner, between the
// heart and the share button (#81): it changes what the details are, as they do.
test('the button of the board is in the corner of the details, between the heart and the share button', () => {
  const page = read('index.html');
  const at = (id) => page.indexOf(`id="${id}"`);
  assert.ok(at('panel-favourite') > 0 && at('panel-favourite') < at('panel-board') && at('panel-board') < at('panel-share') && at('panel-share') < at('panel-close'));
  assert.match(page, /<button type="button" class="board-toggle" id="panel-board" hidden aria-pressed="false" aria-label="Enlarge" data-i18n-aria-label="panel\.enlarge" title="Enlarge" data-i18n-title="panel\.enlarge" data-icon="mdiArrowExpand"><\/button>/);
});

// The help says what the heart and the bookmark keep (#476), each with its sign, tapped on a phone and clicked with a mouse.
test('the help has a line for the bookmark below that of the heart, in every language', async () => {
  const html = read('index.html');
  const app = read('app.js');
  assert.match(html, /<li><span class="sign" data-icon="mdiHeart"><\/span>.*<\/li>\n\s*<li><span class="sign" data-icon="mdiBookmark"><\/span><p><b id="use-bookmark" data-i18n="about\.useBookmark">Tap the bookmark:<\/b> <span data-i18n="about\.useBookmarkText">/);
  assert.match(app, /\$\('use-bookmark'\)\.textContent = t\('about\.useBookmarkMouse'\);/);
  assert.match(en['about.useFavouriteText'], /^makes a stop, a line or a connection from A to B a favourite\./);
  const { 'about.useFavouriteText': heart, 'about.useBookmark': tap, 'about.useBookmarkMouse': click, 'about.useBookmarkText': bookmark, 'connection.gone': gone } = (await import(new URL('locales/de.js', publicDir))).default;
  assert.deepEqual([tap, click], ['Lesezeichen antippen:', 'Lesezeichen anklicken:']);
  assert.match(heart, /^favorisiert eine Haltestelle, eine Linie oder eine Verbindung von A nach B\./);
  assert.equal(bookmark, 'merkt eine Verbindung mit Tag und Uhrzeit. Sie steht bis zum Ende ihres Tages in der Suche ganz oben.');
  assert.equal(gone, 'Die Verbindung von {time} ist schon gefahren.');
});

// Where favourites and the rest are kept, and that Safari does not keep them for ever (#475): in the help, after what the heart
// and the bookmark do, the second sentence only where it applies.
test('the help says where things are kept, and to those with Safari how to keep them for good', async () => {
  const html = read('index.html').replace(/\n\s*<!--[\s\S]*?-->/g, '');
  const app = withoutComments(read('app.js'));
  assert.match(html, /<\/ul>\n\s*<h3 data-i18n="about\.kept">What is saved<\/h3>\n\s*<p><span data-i18n="about\.keptText">[^<]+<\/span> <span id="about-forgets" hidden><\/span><\/p>/);
  assert.match(app, /safariForgets\(navigator, navigator\.standalone === true \|\| matchMedia\('\(display-mode: standalone\)'\)\.matches\)/);
  assert.match(app, /forgets === 'mac' \? t\('about\.keptMac'\) : t\('about\.keptPhone', \{ share: forgets === 'menu' \? t\('about\.keptShareMenu'\) : t\('about\.keptShare'\) \}\)/);
  const { default: de } = await import(new URL('locales/de.js', publicDir));
  assert.equal(de['about.kept'], 'Was gespeichert wird');
  assert.equal(de['about.keptText'], 'Favoriten, gemerkte Verbindungen und Einstellungen bleiben in diesem Browser. Auf anderen Geräten sind sie nicht da.');
  for (const text of [de['about.keptPhone'], de['about.keptMac']]) {
    assert.match(text, /^Safari löscht sie, wenn man diese Seite etwa einen Monat lang nicht benutzt, auf älteren Geräten schon nach einer Woche\. /);
    assert.match(text, / Am besten gleich, denn Favoriten aus Safari kommen nicht mit\.$/);
  }
  assert.match(de['about.keptPhone'], / Auf dem Home-Bildschirm bleiben sie erhalten: \{share\}, dann „Zum Home-Bildschirm“\. /);
  // (a newer iPhone has it in a menu, whose sign changed from one year to the next)
  assert.equal(de['about.keptShare'], '„Teilen“');
  assert.equal(de['about.keptShareMenu'], 'im Menü von Safari „Teilen“');
  assert.match(de['about.keptMac'], / Im Dock bleiben sie erhalten: „Ablage“, dann „Zum Dock hinzufügen“\. /);
});

// What is open is kept with one button in the corner (#476): a stop, a line or the way between two stops as a favourite, with
// the heart; one connection, which has its day and its times, with a bookmark.
test('the heart keeps a stop, a line or a route, the bookmark in its place an open connection', () => {
  const app = withoutComments(read('app.js'));
  const css = read('style.css');
  const open = app.slice(app.indexOf('function openFavourite()'), app.indexOf('function showFavourite()'));
  // (the route from wherever the visitor is where the list is from their own place)
  assert.match(open, /type === 'journeys'\) return \{ kind: 'routes', item: routeFavourite\(selection\.data, Boolean\(selection\.mine\)\) \};/);
  // (one that would be gone at once, as it was for another day, cannot be kept)
  assert.match(open, /type === 'connection'\) \{\s*const item = savedItem\(selection\.data\);\s*return isSaved\(saved, item\.path\) \|\| keptOn\(\[item\], now\(\), dayOf\)\.length \? \{ kind: 'connections', item \} : null;/);
  const show = app.slice(app.indexOf('function showFavourite()'), app.indexOf("shareButton.addEventListener('click'"));
  assert.match(show, /saves \? \(yes \? t\('saved\.remove'\) : t\('saved\.save'\)\)/);
  assert.match(show, /classList\.toggle\('saves', saves\)/);
  assert.match(show, /mdiBookmark : mdiBookmarkOutline/);
  assert.match(show, /favouriteNote\.textContent = open\.kind === 'connections' \? t\('saved\.saved'\) : t\('panel\.favourited'\)/);
  // (red is the heart's)
  assert.match(css, /\.heart\.saves\.on \{ color: var\(--accent\); \}/);
});

test('a phone shares an open connection as a text with its link in it, all else as a title with the link (#477)', () => {
  const app = withoutComments(read('app.js'));
  const shared = app.slice(app.indexOf("shareButton.addEventListener('click'"));
  // (many an app takes the link alone where it is given beside a text)
  assert.match(shared, /const \{ type, data \} = state\.selection;\s*navigator\.share\(type === 'connection' && data \? \{ text: connectionMessage\(data, url, drawing\(\)\) \} : \{ title: document\.title, url \}\)\.catch\(\(\) => \{\}\);/);
});

test('planned connections are kept in the browser as every tab of the page changes them', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /const SAVED_KEY = 'netnou\.connections';/);
  // (read again before each change, and as another tab writes them; where the storage is blocked they last as long as the page)
  assert.match(app, /function keepSaved\(change\) \{\s*saved = change\(\(savedUnwritten \? null : storedSaved\(\)\) \?\? saved\);/);
  assert.match(app, /addEventListener\('storage', \(\{ key \}\) => \{\s*if \(key !== SAVED_KEY && key !== null\) return;\s*saved = storedSaved\(\) \?\? saved;/);
  // (the page of the server and its worker have the module with the others)
  assert.match(read('sw.js'), /'\/?saved\.js'/);
});

test('the list of the connections kept is a step of the history at the address of the map, which nobody else can open', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /if \(type === 'saved'\) \{\s*beginSaved\(state\.selection\);\s*return;\s*\}/);
  assert.match(app, /history\[stepHeld \? 'replaceState' : 'pushState'\]\(\{ saved: true \}, '', new URL\(boardQuery\(location\.search, null\), document\.baseURI\)\);/);
  // (Back and a reload open it again; closed, the map has a step of its own)
  assert.match(app, /if \(here\(\)\) openAddress\(\);\s*else if \(savedStep\(\)\) openSaved\(true\);\s*else if \(!panel\.hidden\) closePanel\(\);/);
  assert.match(app, /if \(path === here\(\) && !\(history\.state\?\.saved && state\.areaShown\)\) \{\s*stepHeld = false;/);
  // (nothing is asked for it as for other details, whose answers the page would take for a stop's)
  assert.match(app, /if \(selection\.type === 'saved'\) \{\s*renewSaved\(\);\s*return;\s*\}/);
  // (nor on a display, where nobody plans)
  assert.match(app, /const savedShown = \(\) => \(state\.display \|\| FIXED \|\| !state\.areaShown \? \[\] : keptOn\(saved, now\(\), dayOf\)\);/);
});

test('what is known of a kept connection comes from the server alone, never from what the page opened it with', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /if \(sentAt === null && selection\.type === 'connection' && isSaved\(saved, data\.path\)\) keepSaved\(\(kept\) => refreshed\(kept, data\.path, savedItem\(data\)\)\);/);
});

test('a kept connection opens as itself, and the list of them is there again whatever happens on the way', () => {
  const app = withoutComments(read('app.js'));
  // (its trips those of another one by now, as a new timetable gives the ids anew: looked for by its address, not shown as that one)
  assert.match(app, /const another = selection\.type === 'connection' && data && selection\.data && data\.path !== selection\.data\.path;\s*if \(data && !another\) \{/);
  assert.match(app, /\} else if \(another \|\| \(selection\.type === 'connection' && selection\.data && res\.status === 404\)\) \{\s*visited\.delete\(selection\.path\);/);
  // (a route from where the visitor is asks for that also where the destination is a favourite with lines of its own, whose answer is the second)
  assert.match(app, /remember\(selection\);\s*if \(selection\.whence\) askWhence\(selection\);/);
  // (a cancelled one has the way on to those from now: the list it was opened from has none)
  assert.match(app, /ran: state\.selection\.ran && over, alone: !state\.selection\.from \|\| fromSaved\(\) \}/);
  // (the list is no answer that could fail: the card says that the connection is lost)
  assert.match(app, /const answered = state\.selection && state\.selection\.type !== 'saved' \? state\.selection : null;\s*if \(state\.online && answered\?\.loaded && !panel\.hidden && !answered\.failing && !answered\.left\) disconnected\(answered\);/);
  assert.match(app, /if \(went && \(panel\.hidden \|\| !answered\)\) \$\('status-said'\)/);
  // (back from what did not load, and to a step of it before the page knows what it has)
  assert.match(app, /if \(back\.selection\.type === 'saved'\) \{\s*openSaved\(true\);\s*return;\s*\}\s*restore\(back\);/);
  assert.match(app, /if \(!state\.areaShown \|\| here\(\) \|\| !history\.state\?\.saved \|\| state\.board !== null\) return false;/);
  assert.match(app, /if \(path === here\(\) && !\(history\.state\?\.saved && state\.areaShown\)\) \{/);
});

test('nothing kept is lost to a wrong clock, a full storage or an answer that did not come', () => {
  const app = withoutComments(read('app.js'));
  // (none goes before the server has said what time it is)
  assert.match(app, /if \(state\.online && keptOn\(saved, now\(\), dayOf\)\.length < saved\.length\) keepSaved/);
  // (what could not be stored is not read again)
  assert.match(app, /saved = change\(\(savedUnwritten \? null : storedSaved\(\)\) \?\? saved\);\s*try \{\s*localStorage\.setItem\(SAVED_KEY, JSON\.stringify\(saved\)\);\s*savedUnwritten = false;\s*\} catch \{\s*savedUnwritten = true;/);
  // (one that leaves later is asked for once with the list open: once it was answered)
  assert.match(app, /if \(known\) \{\s*state\.selection\?\.asked\?\.add\(path\);/);
});

test('the next connection kept is below the search on the header card, out of the way while there is none', () => {
  const page = read('index.html');
  assert.match(page, /<div class="next" id="saved-next" hidden><\/div>/);
  // (as narrow as the card is, however long the name of the stop; out of sight on a folded card with the rest)
  assert.match(read('style.css'), /\n\.next \{ min-width: 0; \}/);
  assert.ok(page.indexOf('id="saved-next"') > page.indexOf('id="search-note"') && page.indexOf('id="saved-next"') < page.indexOf('class="chips-row"'));
});

// A board that fills the screen covers the card with its gear (#438): one of its own, before the button that makes it small.
test('a board that fills the screen has a gear of its own, which opens the same settings below it', () => {
  const page = read('index.html');
  const css = read('style.css');
  const app = withoutComments(read('app.js'));
  const at = (id) => page.indexOf(`id="${id}"`);
  assert.ok(at('panel-favourite') < at('panel-settings') && at('panel-settings') < at('panel-board'));
  assert.match(page, /<button type="button" class="board-gear" id="panel-settings" aria-label="Settings" data-i18n-aria-label="settings\.title" title="Settings" data-i18n-title="settings\.title" aria-expanded="false" aria-controls="settings" data-icon="mdiCog"><\/button>/);
  // (only there, and not on a screen on a wall or as one, where nothing is to be touched)
  assert.match(css, /\n\.board-gear \{ display: none; \}/);
  assert.match(css, /:root\[data-board="alone"\]:not\(\[data-display\]\) \.board-gear \{ display: grid; \}/);
  assert.equal(css.match(/\.board-gear \{[^}]*display: grid/g).length, 1);
  // (the box is out of sight with the card it hangs at: not here, where it is below this gear, also on a narrow phone, with its tip at it)
  assert.match(css, /:root\[data-board="alone"\] \.bubble \{[^}]*position: fixed;[^}]*visibility: visible;/);
  assert.match(css, /:root\[data-board="alone"\]:not\(\[data-display\]\) \.panel \.panel-head\.board-head h2 \{ padding-inline-end: 166px; \}/);
  // (on a screen on end the name is below the four of them, with all of the width, as beside them a phone has room for a word)
  assert.match(css, /@media \(orientation: landscape\) \{ :root\[data-board="alone"\]:not\(\[data-display\]\) \.panel \.panel-head\.board-head h2 \{ padding-inline-end: 166px; \} \}/);
  assert.match(css, /:root\[data-board="alone"\]:not\(\[data-display="fixed"\]\) \.panel \.panel-head\.board-head:not\(\.columns\) \{ padding-top: max\(0\.6em, 46px\); \}\s*:root\[data-board="alone"\]:not\(\[data-display="fixed"\]\) \.panel \.panel-head\.board-head h2 \{ padding-inline-end: 0; \}/);
  // (the grip at the top of a phone's board keeps clear of it: 64 px wide, its end where a finger's room for the gear begins)
  assert.match(css, /:root\[data-board="alone"\]:not\(\[data-display\]\) \.handle \{ inset-inline-start: min\(50% - 32px, 100% - 242px - var\(--safe-end\)\); \}/);
  // (a second press on it closes them, a touch beside them as well; Escape and that bring the keyboard back to it)
  assert.match(app, /\[settings, settingsButton, boardGear, languagesDialog, travelDialog\]\.some\(\(node\) => node\.contains\(event\.target\)\)\) return;\s*showSettings\(false\);/);
  assert.match(app, /for \(const button of \[settingsButton, boardGear\]\) button\.setAttribute\('aria-expanded', String\(open\)\);/);
  assert.match(app, /boardGear\.addEventListener\('click', \(event\) => \{\s*const open = settings\.hidden;\s*if \(open\) settingsFrom = '#panel-settings';\s*showSettings\(open\);/);
  // (by the keyboard, into them: they are not after it in the page)
  assert.match(app, /if \(open\) \(event\.detail === 0 \? languageOpen : settings\)\.focus\(\{ preventScroll: true \}\);/);
  assert.match(page, /<div class="bubble" id="settings" role="group" tabindex="-1"/);
  // (they hang at the one gear or the other: closed where the board begins or ends to fill the screen)
  assert.match(/function setBoard\([\s\S]*?\n\}/.exec(app)[0], /if \(!settings\.hidden && \(was === 100\) !== \(share === 100\)\) showSettings\(false\);/);
});

test('where the connection is lost, the details say how old they are, and what did not load keeps the way back and is tried again', () => {
  const app = withoutComments(read('app.js'));
  // until a first answer has come, every try is the first: what failed to load opens as it would have, with its address
  assert.match(app, /first \|\|= !selection\.loaded;/);
  // a fetch that fails keeps what is shown, with a note of the time of its last answer, which a screen reader hears once:
  // written only as it changes
  assert.match(app, /if \(state\.selection === selection && selection\.turn === turn\) \{\s*if \(!answered\) selection\.unanswered = true;\s*disconnected\(selection\);/);
  assert.match(app, /if \(!was\) say\(selection\.loaded \? lostSince\(\) : t\('panel\.loadFailed'\)\);/);
  assert.match(app, /function say\(text\) \{\s*const said = \$\('panel-said'\);\s*if \(said\.textContent !== text\) said\.textContent = text;/);
  assert.match(read('index.html'), /<p class="spoken" id="panel-said" role="status"><\/p>/);
  // the way back from what did not load is not the history's: the address never went there
  // (not from details Back has left already, while the address it went to opens)
  assert.match(app, /if \(state\.selection\?\.left\) return;\s*(\/\/[^\n]*\n\s*)*if \(event\.detail === 0 && \(panel\.contains\(document\.activeElement\) \|\| document\.activeElement === document\.body\)\) focusBack = openedBy\(state\.selection\);\s*if \(state\.selection\?\.loaded\) history\.back\(\);\s*else backFromFailed\(\);/);
  // tried again at once when the browser is online again
  assert.match(app, /addEventListener\('online', \(\) => \{/);
});

test('without a connection the card says it, and the map goes on with what it has, not covered by a banner (#382)', () => {
  const app = withoutComments(read('app.js'));
  const css = read('style.css');
  // no banner says it: neither its text nor a way to show it so is left
  assert.doesNotMatch(app, /banner\.offline|bannerOffline/);
  for (const language of ['de', 'en']) assert.doesNotMatch(read(`locales/${language}.js`), /'banner\.offline'/);
  assert.match(app, /const text = state\.note \?\? state\.banner \?\? '';/);
  // the card's line, as dark as the text; read out once as the connection goes, where open details do not say it
  // themselves, and emptied as it comes back, which is not read out
  assert.match(css, /\.status\[data-state="error"\] \{ color: var\(--text\); \}/);
  // (outside the card, which hides what it holds where it is folded)
  assert.match(read('index.html'), /<p class="spoken" id="map-said" role="status"><\/p>\s*<!--[^]*?-->\s*<p class="spoken" id="status-said" role="status"><\/p>/);
  assert.match(app, /const went = !state\.lost;\s*state\.lost = true;[^]*?if \(went && \(panel\.hidden \|\| !answered\)\) \$\('status-said'\)\.textContent = t\('status\.noConnection'\);/);
  // (a server that loads its timetable is a connection: not lost, and what was said of a loss emptied unread, as on an answer)
  assert.match(app, /state\.lost = false;\s*\$\('status-said'\)\.textContent = '';\s*showBanner\(loadingText\(data\), true\);/);
  // (and what the server said as it loaded its timetable goes as the connection does; that the map cannot be drawn stays)
  assert.match(app, /if \(state\.bannerOfServer\) showBanner\(null\);/);
  assert.match(app, /state\.bannerOfServer = Boolean\(message\) && ofServer;/);
  assert.match(app, /showBanner\(null\);\s*(\/\/[^\n]*\n\s*)*state\.lost = false;\s*\$\('status-said'\)\.textContent = '';/);
  // an empty map says that its vehicles come once the connection is back, also with nothing open; of the kinds shown,
  // and not where none is
  // (where the connection is lost, not while the server loads its timetable; the kinds by the chips the card shows; an
  // open line's own vehicles whatever is chosen)
  assert.match(app, /const kinds = \(\) => selection\?\.type === 'line' \|\| ofJourney\(selection\) \|\| \[\.\.\.chipCounts\]\.some\(\(\[mode, node\]\) => state\.enabled\.has\(mode\) && !node\.parentElement\.hidden\);\s*const lost = state\.lost && \(panel\.hidden \|\| Boolean\(selection\?\.failing\)\) && state\.board === null && !state\.display && tip\.hidden && \(offer\.hidden \|\| offerWaits\(\)\) && kinds\(\);/);
  // the one tip waits for a later landing at a stop
  assert.match(app, /OFFERING \|\| UNDO \|\| connectionLost\(\)\) return;/);
});

test('what gets the keyboard focus in the details is in sight: clear of the timetable heading, which waits at the foot only where there is room, in a sheet risen as far as it needs, never on credits under it', () => {
  const app = withoutComments(read('app.js'));
  // the keyboard's focus alone, and not the focus given back after an answer of the server, which leaves the list where it is
  assert.match(app, /if \(focusGivenBack \|\| !event\.target\.matches\(':focus-visible'\)\) return;/);
  assert.match(app, /focusGivenBack = true;\s*const same = which && focused >= 0[^\n]*\n\s*if \(again\) again\.focus/);
  // clear of the heading of a line's timetable waiting at the foot
  assert.match(app, /const bottom = pinned && !pinned\.contains\(target\) \? pinned\.getBoundingClientRect\(\)\.top : box\.bottom;/);
  // a sheet too low for it rises to the lowest of its heights that leaves the room, for a row and for the timetable's key
  assert.match(app, /const lacks = target\.offsetHeight \+ 16 - \(bottom - box\.top\);/);
  // (the heading as it is after the browser scrolled the list for the focus, not as the last scroll left it)
  assert.match(app, /if \(!narrowScreen\.matches \|\| state\.board !== null\) return null;\s*pinTimetable\(\);/);
  assert.match(app, /return higher\.find\(\(height\) => height - now >= lacks\) \?\? higher\.at\(-1\) \?\? null;/);
  assert.equal(app.match(/const height = sheetFor\((event\.target|heading)\);\s*if \(height !== null\) \{\s*restSheet\(height\);/g)?.length, 2);
  // a line's timetable heading waits at the foot only where a stop and its ring fit beside it, else it comes after them
  assert.match(app, /const loose = !panel\.classList\.contains\('dragging'\) && panelBody\.clientHeight - head\.offsetHeight < Math\.max\(row\?\.offsetHeight \?\? 0, 36\) \+ 16;/);
  assert.match(app, /head\.classList\.toggle\('pinned', !loose && /);
  assert.match(read('style.css'), /\.timetable-head\.loose \{ position: static; \}/);
  // the credits are out of the keyboard's way where the details lie over their middle, with the map's buttons moved
  assert.match(app, /credits\.inert = !panel\.hidden && box\.width > 0 && panel\.contains\(document\.elementFromPoint\(/);
  assert.match(app, /group\.style\.visibility = squeezed && !fits\(group\) \? 'hidden' : '';\s*\}[\s\S]{0,700}?\s+placed\(\);/);
});

test('on a phone the details never lie under the header card: they move with its foot, and its grip keeps a finger\'s room above them', () => {
  const app = withoutComments(read('app.js'));
  const css = read('style.css');
  // up to the card's foot at most, as far below it as its grip needs, unfolded and folded
  assert.match(app, /const high = sheetTop\(\$\('controls'\)\.getBoundingClientRect\(\)\.bottom, sheetGap\(\)\);/);
  // (where there is too little room, as on a phone on its side, the strip gives way first, then the head runs off the foot)
  assert.match(app, /return Math\.round\(Math\.max\(room - gap, Math\.min\(low, SHEET_MIDDLE \* viewSize\.y, room - 8\)\)\);/);
  assert.match(app, /const room = sheetTop\(foot, gap\);/);
  assert.match(app, /if \(!unfolded \|\| gripRow\.matches \|\| state\.display\) return 8;[^]*return gripFoot \+ 4 \+ GRIP_REACH_PX;/);
  // gliding with the card as it unfolds and folds, and at once under a finger that pulls its grip
  assert.match(app, /sizeCard\(fold \? low : high\);\s*followCard\(controls\.getBoundingClientRect\(\)\.top \+ \(fold \? low : high\), sheetGap\(!fold\), false\);/);
  assert.match(app, /sizeCard\(height\);\s*const part = [^\n]*\n\s*followCard\(controls\.getBoundingClientRect\(\)\.top \+ height, [^\n]*, true\);/);
  assert.match(css, /\.panel\.dragging, \.panel\.following, \.dialog\.dragging \{ transition: none; \}/);
  // a touch on the map folds the unfolded card; one on the details does not, or they would move under the finger
  assert.match(app, /\$\('map'\)\.addEventListener\('pointerdown', \(event\) => \{\s*if \(!cardGivesWay\(\) \|\| !card\.unfolded \|\| ofMapButton\(event\)\) return;/);
  // a press on one of the map's buttons does so once it has reached the button, which may move with the card; held
  // sideways the card stays, and the button where it is for a second press (#424)
  assert.match(app, /\$\('map'\)\.addEventListener\('click', \(event\) => \{\s*if \(event\.detail === 0 \|\| !sheetOpen\(\) \|\| !card\.unfolded \|\| !ofMapButton\(event\)\) return;\s*restCard\(true\);[^;]*cardFoldedAt = performance\.now\(\);\s*\}\);/);
  // (and the click that ends that touch does not land on the details gliding up under the finger meanwhile; the map's
  // own buttons, and a click of no finger, keep theirs)
  assert.match(app, /const swallow = \(click\) => \{\s*stop\(\);\s*if \(click\.detail === 0 \|\| !panel\.contains\(click\.target\)\) return;/);
  assert.match(app, /document\.addEventListener\('click', swallow, true\);\s*addEventListener\('pointerdown', stop, true\);\s*addEventListener\('keydown', stop, true\);/);
  // (a sheet as high as it is by itself, moved down by the card, goes back to that, gliding there in px first)
  assert.match(app, /if \(!sheetAtTop && natural && height >= own\) \{\s*sheetOwn = null;\s*if \(panel\.classList\.contains\('sized'\)\) restNatural\(now\);/);
  assert.match(app, /setSheetHeight\(natural\);\s*sheetNatural = natural;/);
  // details opened anew are as high as they are by themselves, not at the top as the last ones were
  assert.match(app, /if \(height === null\) \{\s*sheetAtTop = false;\s*sheetOwn = null;\s*\}/);
  // where the sheet can go neither way under the unfolded card, a tap on its bar folds the card; pulled past its
  // highest it stops short of the card
  assert.match(app, /if \(card\.unfolded && Math\.abs\(next - now\) <= 4\) \{\s*restSheet\(heights\[2\]\);\s*restCard\(true\);\s*\} else restSheet\(next\);/);
  assert.match(app, /setSheetHeight\(Math\.max\(24, Math\.min\(high \+ 16, Math\.max\(high, below\), drag\.height \+ by\)\)\);/);
  assert.doesNotMatch(app, /for \(const surface of \[\$\('map'\), panel\]\)/);
  assert.match(app, /if \(!cardGivesWay\(\) \|\| !card\.unfolded \|\| ofMapButton\(event\)\) return;\s*restCard\(true\);\s*cardFoldedAt = performance\.now\(\);/);
  // the details pulled on up past their highest under the unfolded card, or flicked up from there, fold it
  assert.match(app, /else if \(card\.unfolded && rest >= top - 1 && [^\n]*\) \{\s*restSheet\(top\);\s*restCard\(true\);\s*\} else restSheet\(rest\);/);
  // the grip: 44 px with its strip below; folded over the details, the pill's column up over the title instead, clear of
  // the lens and the gear, and not over a search or the settings in that row
  assert.match(app, /const GRIP_REACH_PX = 31;/);
  assert.match(css, /height: var\(--reach, 31px\); touch-action: none; \}/);
  assert.match(app, /grip\.style\.setProperty\('--up', `\$\{GRIP_REACH_PX \+ 2 - reach\}px`\);/);
  assert.match(app, /for \(const button of controls\.querySelectorAll\('\.title > button'\)\)/);
  assert.match(css, /\.controls\.searching \.reach-up, \.controls:has\(#settings:not\(\[hidden\]\)\) \.reach-up \{ display: none; \}/);
  // the bar's ring inside it, whole, as a row's
  assert.match(css, /\.handle:focus-visible \{ outline-offset: -2px; \}/);
});

test('a finger finds what it means on every touch screen: vehicles, the names of stops, chips, switches and results', () => {
  const app = withoutComments(read('app.js'));
  const css = read('style.css');
  // a finger's tap reaches a vehicle out to a ring, which gives way to every vehicle drawn there and to a stop; a mouse and
  // the crosshair keep to what is drawn
  assert.match(app, /const VEHICLE_RING_PX = 22;/);
  assert.equal(app.match(/ring: VEHICLE_RING_PX, vehicle:/g)?.length, 4);
  // (not a vehicle out of sight, under the card, the details or the map's buttons)
  assert.match(app, /const ringed = d > hit\.r && finger && hit\.ring && d <= hit\.ring && onFreeMap\(hit\);/);
  assert.match(app, /score = ringed \? 2000 \+ d - hit\.r : d \+ layerOf\(hit\);/);
  assert.match(app, /fingerOnMap = event\.pointerType === 'touch';/);
  assert.match(app, /const hit = hitTest\(event\.point, \{ finger: fingerOnMap \}\);/);
  // a stop's name opens it: its letters after a vehicle drawn over them and after a stop's mark, a finger a little past them
  assert.match(app, /nameHits\.push\(\{ x: mark\.x, y: mark\.y, r: 0, box: \[place\.left - 2, place\.y - mark\.tall \/ 2, mark\.width \+ 4, mark\.tall\], station, named: true/);
  assert.match(app, /if \(dx === 0 && dy === 0\) score = layerOf\(hit\) \+ STOP_HIT_PX;\s*else if \(finger && dx <= NAME_REACH_PX && dy <= \(44 - h\) \/ 2\) score = 2000 \+ Math\.hypot\(dx, dy\);/);
  assert.match(read('stops.js'), /export const NAME_HEIGHT = 16;/);
  // the phone's one row of chips also on a touch screen as low as a phone on its side; the chips, the switch of the
  // details and Filter 44 px high on every touch screen, the rows of chips as far apart where they wrap
  assert.match(css, /@media \(max-width: 720px\), \(pointer: coarse\) and \(max-height: 500px\) \{\s*\.chips-row \{ margin: 0 -12px; \}/);
  assert.match(css, /@media \(max-width: 720px\), \(pointer: coarse\) \{\s*\.chips \.chip \{ position: relative; \}\s*\.chips \.chip::after \{ content: ""; position: absolute; top: calc\(50% - 22px\); left: -3px; right: -3px; height: 44px; \}\s*\.chips \{ row-gap: 16px; \}\s*\.panel-head \.view-switch button::after/);
  // results of the search 44 px high on a touch screen; while a screen's keyboard is up, the list down to above it, never
  // under it, with room between them; a tap outside the search then only shuts it (the map, the head of the details), a
  // click with a mouse does what it does
  assert.match(css, /\.search-results li:not\(\.search-heading, \.own-said\) \{ min-height: 44px; \}/);
  assert.match(app, /drop\.style\.maxHeight = `\$\{Math\.floor\(Math\.max\(Math\.min\(3 \* 44, visible - 8\), visible - KEYBOARD_ROOM_PX\)\)\}px`;/);
  assert.match(app, /if \(!keyboardUp \|\| event\.pointerType === 'mouse' \|\| document\.activeElement !== searchField \|\| !searchBox\.classList\.contains\('open'\) \|\| searchBox\.contains\(event\.target\)\) return;\s*swallowClick\(\);/);
  assert.match(app, /function swallowClick\(\) \{\s*const swallow = \(click\) => \{\s*stop\(\);\s*if \(click\.detail === 0\) return;\s*click\.stopPropagation\(\);\s*click\.preventDefault\(\);/);
  // (not a page zoomed in to read: a keyboard comes with the field's focus, at the page's own scale)
  assert.match(app, /document\.activeElement === searchField && Math\.abs\(view\.scale - 1\) < 0\.01;/);
  // (the map's tap is that click: nothing more to hold back on the map, so the next tap there is its own at once)
  assert.doesNotMatch(app, /searchShutAt/);
  // (a board's grip on a touch screen on its side 44 px wide, over the board and not the map)
  assert.match(css, /@media \(pointer: coarse\) and \(orientation: landscape\) \{\s*:root\[data-board\] \.handle \{ inset-inline-start: -10px; width: 44px; \}/);
  // (and no ring reaches a vehicle out of sight, under a bubble as well)
  assert.match(app, /function onFreeMap\(hit\) \{\s*if \(hiddenByBubble\(hit\)\) return false;/);
});

test('a dialog that says something opens on its text, which the keys scroll and which is a stop of its own while it is long', () => {
  const app = withoutComments(read('app.js'));
  const html = read('index.html');
  for (const id of ['about', 'notes']) assert.match(html, new RegExp(`<div class="dialog-body" role="document" aria-labelledby="${id}-title" tabindex="-1">`));
  // the one of the directions to choose is its choices, and opens on its button
  assert.match(html, /<button[^>]*id="choice-close"[^>]*><\/button>\s*<div class="dialog-body">/);
  assert.match(app, /\$\('about-open'\)\.addEventListener\('click', \(\) => openOnText\(aboutDialog\)\);/);
  assert.match(app, /openOnText\(notesDialog\);/);
  assert.match(app, /const scrollStop = \(text\) => \{ text\.tabIndex = text\.scrollHeight > text\.clientHeight \+ 1 \? 0 : -1; \};/);
  assert.match(app, /dialog\.showModal\(\);\s*text\.scrollTop = 0;\s*scrollStop\(text\);\s*text\.focus\(\{ preventScroll: true \}\);/);
  assert.match(app, /for \(const id of \['about', 'notes'\]\) textStops\.observe\(\$\(id\)\.querySelector\('\.dialog-body'\)\);/);
  // its ring a frame inside the dialog's edge, over the button in its corner
  assert.match(read('style.css'), /\.dialog:has\(> \.dialog-body:focus-visible\)::after \{ content: ""; position: absolute; inset: 0; z-index: 3; border: 2px solid var\(--accent\);/);
});

test('the keyboard reaches the map from its first stop, and the map shows its keys while it has the keyboard', () => {
  const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
  const app = withoutComments(read('app.js'));
  const css = read('style.css');
  // (the way to the map is the first stop of the Tab key, before the offer of a language and the details, which come first
  // of the rest since #290; seen only while it has the focus, and not where there is no map to go to)
  assert.match(html, /<body>\s*<a class="skip" id="skip-map" href="#map" data-i18n="map\.skip">/);
  assert.match(app, /\$\('skip-map'\)\.addEventListener\('click', \(event\) => \{\s*event\.preventDefault\(\);\s*map\.getCanvas\(\)\.focus\(\);/);
  assert.match(css, /\.skip:not\(:focus\) \{ transform: translateY\(calc\(-100% - var\(--gap\) - var\(--safe-top\) - 24px\)\); \}/);
  assert.match(css, /:root\[data-board="alone"\] \.skip, :root\[data-display="fixed"\] \.skip \{ display: none; \}/);
  // (the keys show and go with the crosshair, hidden from a screen reader, which has them as the map's description; the free
  // map of the crosshair and its tooltip end above them; the other notes give way meanwhile)
  assert.match(app, /if \(!keysOnMap\(\)\) \{\s*showMapKeys\(false\);\s*dropAim\(\);/);
  assert.match(app, /const mapKeys = el\('p', \{ class: 'tip map-keys', 'aria-hidden': 'true' \}\);/);
  assert.match(app, /const aboveKeys = \(padding\) => \(keys === null \? padding : \{ \.\.\.padding, bottom: Math\.max\(padding\.bottom, viewSize\.y - keys \+ 8\) \}\);/);
  assert.match(app, /if \(keys !== null\) edges\.bottom = Math\.min\(edges\.bottom, keys - 4\);/);
  // (in a short window, where they would leave the crosshair no room, they give way to it)
  assert.match(app, /if \(room\.covered && keysTop\(\) !== null\) \{\s*mapKeys\.classList\.add\('gave-way'\);/);
  // (the other notes wait while the keys show, and while the settings are open)
  assert.match(css, /body:has\(> \.map-keys:not\(\[hidden\], \.gave-way\)\) :is\(#tip, #offer, #map-note\),\s*body:has\(#settings:not\(\[hidden\]\)\) :is\(#tip, #offer, #map-note\) \{ visibility: hidden; \}/);
  // (above the banner where both stand at the foot of the map; placed anew as it comes and goes)
  assert.match(app, /if \(meets\(banner, mapKeys\.getBoundingClientRect\(\)\)\) mapKeys\.style\.bottom = /);
  assert.match(app, /crossResized\.observe\(\$\('banner'\)\);/);
  // (on a narrow screen, where the banner stands in the middle, the crosshair and its tooltip on the side of it with more room)
  assert.match(app, /padding = viewSize\.y - below\.top - below\.bottom >= viewSize\.y - above\.top - above\.bottom \? below : above;/);
  assert.match(app, /if \(padding\.top >= banner\.bottom\) edges\.top = Math\.max\(edges\.top, banner\.bottom \+ 4\);\s*else edges\.bottom = Math\.min\(edges\.bottom, banner\.top - 4\);/);
  // (not half under the card in a short window: they give way there too)
  assert.match(app, /if \(mapKeys\.style\.visibility === 'hidden' \|\| meets\(\$\('controls'\)\.getBoundingClientRect\(\), mapKeys\.getBoundingClientRect\(\)\)\) mapKeys\.classList\.add\('gave-way'\);/);
});

test('the map with the keyboard has its crosshair in the middle of its free part, and Enter opens what lies under it', () => {
  const app = withoutComments(read('app.js'));
  // where the card and the details leave the map free, a sheet that leaves too little of it coming down
  // (as the keyboard comes onto the map, not as the card or a sheet changes later, which may be the visitor's own doing)
  assert.match(app, /if \(arrived\) roomForCross\(\);\s*const was = cross\.placed \? cross\.point : null;[\s\S]*?cross\.view = \{ \.\.\.viewSize \};\s*clearMapButtons\(\);\s*showMapKeys\(true\);\s*let room = crossRoom\(\);[\s\S]*?\s*cross\.free = room\.padding;\s*cross\.covered = room\.covered;/);
  assert.match(app, /placeCross\(true\);/);
  // (one test for the room: a sheet down to the highest height at which the map fits; never against a hand)
  assert.match(app, /const fitting = heights\.filter\(\(height\) => freeMap\(height\)\.fits\);/);
  assert.match(app, /if \(panel\.classList\.contains\('dragging'\) \|\| \$\('controls'\)\.classList\.contains\('dragging'\)\) return;/);
  // (on a wide screen too low for the map beside the card or below it, the strip below the card, clear of the details and the
  // map's buttons; the card is left as the visitor has it)
  assert.match(app, /const padding = \{ top: Math\.max\(card\.bottom, bubble\?\.bottom \?\? 0\) \+ margin, bottom: viewSize\.y - bottom \+ margin, left: left \+ margin, right: viewSize\.x - right \+ margin \};/);
  // (the arrows go from mark to mark where one lies ahead within a step, in the way of the key; else the map's own step)
  assert.match(app, /if \(along < 6 \|\| along > STEP_PX \|\| across > 0\.58 \* along\) continue;/);
  // (a key held down, and the dots of a far view, travel as without the crosshair)
  assert.match(app, /if \(event\.repeat \|\| map\.getZoom\(\) < LABEL_ZOOM\) \{\s*cross\.step = null;\s*return false;\s*\}/);
  // (what a step goes for is the aim at once, held while it comes)
  assert.match(app, /function aimStep\(hit\) \{\s*cross\.aim = hit;\s*cross\.hushed = null;\s*cross\.step = \{ key: hitKey\(hit\), until: performance\.now\(\) \+ 400 \};/);
  // (of several on one spot, the one a tap opens first; a further press goes to the others before moving on)
  assert.equal(app.match(/\.sort\(\(a, b\) => layerOf\(a\) - layerOf\(b\)\)\[0\]/g)?.length, 2);
  assert.match(app, /const stacked = state\.hits\.filter\(\(hit\) => onSpot\(at, hit\) && !cross\.seen\.has\(hitKey\(hit\)\)\)/);
  // (held while it comes, until its glide ends; the free map from where a sheet comes to rest; what was just aimed at moves
  // with the crosshair where that moves after all)
  assert.match(app, /else map\.once\('moveend', \(\) => \{\s*if \(cross\.step !== step\) return;\s*cross\.step = null;\s*if \(performance\.now\(\) >= step\.sayAt\) sayAim\(\);/);
  assert.match(app, /const sized = panel\.classList\.contains\('sized'\) && parseFloat\(panel\.style\.height\);/);
  // (back under the crosshair, a vehicle is held as after a step; a stale aim is not said)
  assert.match(app, /cross\.aim = mark;\s*cross\.holdR = mark\.vehicle \? CROSS_PX \/ 2 \+ mark\.r : 0;/);
  // (a stop whose name the map writes has a tooltip where a tap there would open something else)
  assert.match(app, /const unseen = aim\?\.named && hitKey\(hitTest\(cross\.point\)\) !== hitKey\(aim\);/);
  assert.match(app, /if \(keysOnMap\(\) && \(key === undefined \|\| hitKey\(cross\.aim\) === key\)\) line\.textContent = text;/);
  // (Escape with nothing open puts the tooltip away until the aim changes, and only that where one showed before the key;
  // the tooltip as wide as the free map lets it be)
  assert.match(app, /addEventListener\('keydown', \(event\) => \{\s*const shown = !tooltip\.hidden;/);
  assert.match(app, /if \(event\.key === 'Escape' && !state\.selection && keysOnMap\(\)\) \{\s*if \(shown\) event\.stopPropagation\(\);\s*cross\.hushed = hitKey\(cross\.aim\) \?\? '';/);
  // (on any change of the map's size, what lies under the crosshair stays there, aimed at or not)
  assert.match(app, /if \(grown\.x \|\| grown\.y \|\| \(\(cross\.aim \|\| cross\.settle\) && performance\.now\(\) < cross\.keepUntil\)\) map\.panBy\(\[-dx, -dy\], \{ duration: 0 \}\);/);
  // (and not placed by the card or the sheet before MapLibre has taken a change of the map's size, which places it then)
  assert.match(app, /const crossResized = new ResizeObserver\(\(\) => \{\s*const box = map\.getContainer\(\);\s*if \(keysOnMap\(\) && box\.clientWidth === viewSize\.x && box\.clientHeight === viewSize\.y\) placeCross\(\);\s*\}\);/);
  assert.match(app, /tooltip\.style\.maxWidth = `\$\{Math\.max\(0, Math\.min\(320, right - left\)\)\}px`;/);
  // (said soon after a step's glide)
  assert.match(app, /const STEP_SAID_MS = 450;/);
  assert.match(app, /if \(zoomKey\(event\) \|\| turnKey\(event\) \|\| stepKey\(event\)\) return;/);
  // (the settings close as the keyboard comes onto the map)
  assert.match(app, /if \(!settings\.hidden\) showSettings\(false\);\s*\}\s*placeCross\(true\);/);
  // (a notice of the last Enter goes as the map moves or the crosshair comes onto something)
  assert.match(app, /if \(hit\) cross\.notice = null;/);
  // (a stop comes back on the place of the mark that was aimed at)
  assert.match(app, /const markAt = hit\.station \? map\.unproject\(\[hit\.x, hit\.y\]\) : null;\s*const opening = openHit\(hit\);/);
  assert.match(app, /\{ station: hit\.station, at: markAt \}/);
  // (back under it, what it opened is its aim again, held and said)
  assert.match(app, /clearTimeout\(cross\.timer\);\s*cross\.timer = setTimeout\(sayAim, STEP_SAID_MS\);\s*if \(Math\.hypot\(mark\.x - at\.x, mark\.y - at\.y\) > 1\) return;/);
  assert.match(app, /opening\.then\(\(opened\) => \{\s*if \(opened !== true\) cross\.opened = null;/);
  assert.doesNotMatch(app, /forCross/);
  // (on a phone an unfolded card folds first, as a tap on the map folds it)
  assert.match(app, /if \(card\.unfolded\) \{\s*card\.unfolded = false;\s*showFold\(\);\s*if \(freeMap\(\)\.fits\) return;\s*\}/);
  // (and where there is no free map at all, no tooltip over the details)
  assert.match(app, /const text = cross\.covered \? null : /);
  assert.match(app, /function clearOfCards\(\) \{\s*return freeMap\(\)\.padding;\s*\}/);
  assert.match(read('style.css'), /left: var\(--cross-x, 50%\); top: var\(--cross-y, 50%\); width: 48px; height: 48px; margin: -24px 0 0 -24px;/);
  // + and − zoom around it, and the map's own keys, which zoom around the middle of all of it, do not hear them
  assert.match(app, /event\.preventDefault\(\);\s*event\.stopPropagation\(\);/);
  assert.match(app, /const wanted = map\.getZoom\(\) \+ by \* \(event\.shiftKey \? 2 : 1\);/);
  assert.match(app, /map\.easeTo\(\{ zoom, around: map\.unproject\(\[cross\.point\.x, cross\.point\.y\]\), duration: 300, easing: \(t\) => t \* \(2 - t\)/);
  // (the first key after a click places and aims it before it acts)
  assert.match(app, /if \(keysOnMap\(\) && !cross\.placed && event\.key !== 'Tab'\) \{\s*placeCross\(!\['Shift', 'Control', 'Alt', 'Meta', 'Escape'\]\.includes\(event\.key\)\);\s*aimCross\(\);\s*if \(event\.key === 'Enter'\) \{\s*event\.preventDefault\(\);\s*return;\s*\}\s*\}\s*if \(zoomKey\(event\) \|\| turnKey\(event\) \|\| stepKey\(event\)\) return;/);
  // the camera's middle is the map's own, as without the keyboard: the page's own moves of the map are not shifted
  assert.doesNotMatch(app, /padding \}\);|setPadding/);
  // what it aims at is what a tap there opens, held while it is inside, shown as for a mouse, and said in a line's words
  assert.match(app, /const hit = held \|\| hitTest\(at\);/);
  assert.match(app, /if \(keysOnMap\(\)\) \{\s*if \(!cross\.placed\) placeCross\(\);/);
  // (not between a change of the map's size and its placing anew; what is on it moved by half the change)
  assert.match(app, /const dx = was \? cross\.point\.x - was\.x - grown\.x \/ 2 : 0;/);
  assert.match(app, /return vehicleName\(\{ name: v\.line, mode: v\.mode \}, \{ to: v\.to, delay: fresh \? v\.delay : null \}, drawing\(\)\);/);
  assert.match(read('index.html'), /<p class="spoken" id="map-said" role="status"><\/p>/);
  // the last input used has the tooltip: a mouse moving over the map, until a key
  assert.match(app, /map\.getCanvas\(\)\.addEventListener\('keydown', \(event\) => \{\s*const shown = !tooltip\.hidden;\s*cross\.mouse = false;/);
  // Enter opens it as a tap does, the keyboard going into its details; on nothing it says so and nothing changes
  assert.match(app, /if \(hit\) openHit\(hit\);\s*else if \(panel\.hidden\) closePanel\(\);/);
  assert.match(app, /if \(event\.key !== 'Enter' \|\| event\.repeat/);
  // (a stop of a board is open already: the keyboard onto the board)
  assert.match(app, /const opening = openHit\(hit\);\s*if \(!opening\) \{\s*panel\.focus\(\{ preventScroll: true \}\);\s*return;\s*\}\s*cross\.opened = /);
  // (a favourite opened by its address: into its details once they are there, if the keyboard waited)
  assert.match(app, /if \(opened === null \|\| !keysOnMap\(\)\) return;\s*if \(opened\) intoDetails\(\);/);
  assert.match(app, /const moves = state\.moves;\s*const res = await askServer\(`api\/address\?path=\$\{encodeURIComponent\(path\)\}`\)\.catch\(\(\) => null\);\s*if \(state\.moves !== moves\) return null;/);
  // (back under the crosshair by its mark, nearest of its places, with the next frame)
  assert.match(app, /cross\.settle = \{ key: opened\.key, until: performance\.now\(\) \+ 1000 \};/);
  // (what Enter opened, opened again by its address, is known by its name and place)
  assert.match(app, /return Boolean\(at\?\.name && Number\.isFinite\(at\.lat\) && Number\.isFinite\(at\.lon\) && sameStop\(opened\.station, at\)\);/);
  assert.match(app, /noticeOnMap\(t\('map\.nothing'\)\);\s*return;/);
  // (a favourite whose address does not answer says so beside it as well)
  assert.match(app, /cross\.opened = null;\s*noticeOnMap\(t\('status\.noConnection'\)\);/);
  // (Enter as the first key after a click shows the crosshair, and opens nothing not yet in sight)
  assert.match(app, /if \(event\.key === 'Enter'\) \{\s*event\.preventDefault\(\);\s*return;\s*\}/);
  // the details give the keyboard back to the map, also where they took the place of others, and what it opened lies under
  // the crosshair again only as those very details close
  assert.match(app, /panelOpener = map\.getCanvas\(\);/);
  assert.match(app, /if \(!openedByCross\(state\.selection\)\) cross\.opened = null;/);
  assert.match(app, /if \(!opened \|\| !keysOnMap\(\) \|\| !panel\.hidden\) return;/);
  assert.match(app, /cross\.opened = null;\s*setSheetHeight\(null\);/);
});

// A double tap on the map zooms in and leaves what is open as it is (#414):
// each tap first came as a click on nothing, which closed the details.
test('a tap on the map where nothing is closes what is open only once no second tap can come close by', () => {
  const app = read('app.js');
  // (a second press within 0.3 s of a tap, as phones give a second tap, 0.5 s of a click, as computers give the second
  // click of a double click, and within MapLibre's 30 px for one double tap)
  assert.match(app, /const DOUBLE_TAP_MS = 300;\s*const DOUBLE_CLICK_MS = 500;\s*const DOUBLE_TAP_PX = 30;/);
  // the close waits, where something is open; with nothing open it is as it was, and while one asks where to go (#445) nothing closes
  assert.match(app, /if \(secondTap\) return;\s*const hit = hitTest\(event\.point, \{ finger: fingerOnMap \}\);\s*settleTap\(false\);\s*if \(hit\) openHit\(hit\);\s*else if \(panel\.hidden\) closePanel\(\);\s*\/\/ [^\n]*\s*else if \(!state\.asking\) tapClose = \{ at: event\.point, moves: state\.moves, timer: setTimeout\(settleTap, fingerOnMap \? DOUBLE_TAP_MS : DOUBLE_CLICK_MS, true\) \};/);
  // a press close by is the second of a double tap (or a tap and a drag): the close is dropped, its click left to the
  // map's zoom; a press further off leaves it to come (the header card would unfold under that finger), and a tap on
  // something drops it, also on what is open
  assert.match(app, /secondTap = Boolean\(tapClose\) && Math\.hypot\(event\.clientX - box\.left - tapClose\.at\.x, event\.clientY - box\.top - tapClose\.at\.y\) < DOUBLE_TAP_PX;\s*if \(secondTap\) settleTap\(false\);/);
  // a press on the details, the header card or the card pointing to what is open drops it: they are about what is open
  assert.match(app, /if \(tapClose && \(!\$\('map'\)\.contains\(event\.target\) \|\| event\.target\.closest\('\.pointer'\)\)\) settleTap\(false\);/);
  // (and the details' sheet dragged as they close writes no height on them: they open next time as high as they are)
  assert.match(app, /if \(!drag \|\| event\.pointerId !== drag\.id \|\| panel\.hidden\) return;\s*const by = drag\.y - event\.clientY;/);
  assert.match(app, /if \(panel\.hidden\) \{\s*setSheetHeight\(null\);\s*return;\s*\}\s*const \[\[t0, y0\]\] = last;/);
  // (not where something else was opened or closed meanwhile: each of those is a move)
  assert.match(app, /if \(close && waiting && state\.moves === waiting\.moves\) closePanel\(\);/);
  // a vehicle kept in sight goes on being followed after a double tap, as after any zoom (#413)
  assert.match(app, /a pinch on the vehicle, \+ and −, which\s*\/\/ zoom around it, the wheel, a double tap\./);
});

test('long without an answer, the details show their delays grey for as long as it lasts and say how old they are; Back without a connection goes to what the page holds', () => {
  const app = withoutComments(read('app.js'));
  const css = read('style.css');
  // grey from two minutes after the last answer, and so for as long as it lasts: never by the timetable alone (#361)
  assert.match(app, /const STALE_S = 120;/);
  assert.match(app, /return now\(\) - shownAt\(selection\) >= STALE_S \? 1 : 0;/);
  // (as the delays turn grey, a screen reader hears it once, however the details come to be drawn anew then)
  // (and as those of connections the server has no time for do, #438)
  assert.match(app, /const old = busyLong\(state\.selection\);\s*if \(stage > \(state\.selection\.stage \?\? 0\) \|\| \(old && !state\.selection\.old\)\) say\(lostSince\(\) \?\? ''\);\s*state\.selection\.stage = stage;\s*state\.selection\.old = old;/);
  assert.match(app, /let shown = data;/);
  assert.doesNotMatch(app, /SCHEDULE_S|byTimetable|offlineSchedule|heardAt/);
  // the note gives the time of what the details show, true whether or not the page saw the connection go: their own last
  // answer, or for "Alle Linien" kept from an earlier one, that one's, with its day where that is another than today (#375);
  // that the delays are not current only where it shows one
  assert.match(app, /const time = formatWhen\(shownAt\(selection\), now\(\)\);/);
  assert.match(app, /const stale = staleness\(\) === 1 && showsDelays\(selection\);\s*if \(selection\.connecting\) return stale \? t\('panel\.connectingStale', \{ time \}\) : t\('panel\.connecting', \{ time \}\);\s*return stale \? t\('panel\.offlineStale', \{ time \}\) : t\('panel\.offline', \{ time \}\);/);
  assert.match(app, /return linesAt \? Math\.min\(selection\.answeredAt, linesAt\) : selection\.answeredAt;/);
  assert.match(app, /data\.linesAt = selection\.data\.linesAt;\s*data\.linesDay = selection\.data\.linesDay;\s*\} else if \(data\.lines\) \{\s*data\.linesLive = givenLive\(data\);\s*data\.linesAt = selection\.answeredAt;\s*data\.linesDay = data\.today \? \{ date: data\.today\.date, last: data\.today\.last \} : null;\s*\}/);
  // the delays held are grey wherever they are drawn: a line's vehicles and the map's, flags and colours, and a vehicle's
  // name says none then; a departure without one keeps its question mark, as at the last answer
  assert.match(app, /colors\.delay\[delaysHeld \? 'none' : delayClass\(v\.delay\)\]/);
  assert.match(app, /color: colors\.delay\[delaysHeld \? 'none' : flag\.color\]/);
  assert.match(app, /delaysHeld = !state\.online && staleness\(\) === 1;/);
  assert.match(app, /delaysHeld = staleness\(\) === 1;/);
  assert.match(read('panel.js'), /stale \? null : delayText\(v\.delay\)/);
  assert.match(app, /return heldShown\(selection\) && selection\.liveAt !== undefined \? selection\.liveAt : realtimeState\(\) === 'live' && shownLive\(selection\);/);
  // a departure shown by its time of day goes once it has left, as one shown by its minutes
  assert.match(app, /\|\| goneSinceDrawn\(at\)\)\) \{/);
  // the note is never cut: it goes on in a second line, between its parts, with its dot
  assert.match(app, /if \(!item\.classList\.contains\('connection'\)\) open\(item\);/);
  assert.match(css, /\.panel-head \.notes \.connection \.part \{ display: inline; padding: 0; white-space: nowrap; overflow: visible; \}/);
  assert.match(read('locales/de.js'), /'panel\.offline': 'Stand \{time\} · offline',\s*'panel\.offlineStale': 'Stand \{time\} · offline · Verspätungen veraltet',/);
  assert.match(read('locales/en.js'), /'panel\.offline': 'As of \{time\} · offline',[^]*'panel\.offlineStale': 'As of \{time\} · offline · delays not current',/);
  assert.match(css, /#panel\.stale \.delay \{ color: var\(--text-muted\); \}/);
  // the folded card does not say what the head says, and a sheet up to it stays below it as it grows
  assert.match(css, /:root\[data-lost\] \.status\[data-state="error"\] \{ display: none; \}/);
  assert.match(app, /if \(sheetAtTop\) setSheetHeight\(sheetHeights\(\)\[2\]\);\s*else followCard\(card\.getBoundingClientRect\(\)\.bottom, sheetGap\(\), false\);\s*\}\)\.observe\(\$\('controls'\)\);/);
  // an address the page cannot ask about: what it showed in this visit, else that it will load, once the connection is back
  assert.match(app, /res = await askServer\(`api\/address\?path=\$\{encodeURIComponent\(path\)\}`\);\s*\} catch \{\s*clearTimeout\(slow\);\s*return here\(\) === path && state\.moves === moves \? addressLost\(path, loaded\) : true;/);
  // (every question to the server gives up after ANSWER_MS: a hang counts as not coming; while the connection fails, after
  // TRY_MS where its answer has not begun, #365)
  assert.match(app, /const whole = giveUp\(ANSWER_MS\);\s*const begun = failingNow\(\) \? giveUp\(TRY_MS\) : null;\s*const asked = fetch\(url, \{ signal: asking\.signal \}\);\s*asked\.then\(\(\) => clearTimeout\(begun\), \(\) => \{\s*clearTimeout\(begun\);\s*clearTimeout\(whole\);\s*\}\);\s*return asked;/);
  assert.deepEqual(app.match(/\bfetch\(/g), ['fetch(']);
  assert.match(app, /function openPending\(\) \{\s*const \{ loaded \} = state\.addressPending;\s*state\.addressPending = false;\s*openAddress\(loaded\)/);
  assert.match(app, /if \(state\.addressPending\) openPending\(\);/);
  // what did not load has the head its row knew of it
  assert.match(app, /hint: tripHint\(row\.dataset\.trip\)/);
  assert.match(app, /if \(type === 'trip' && hint\) return el\('div', \{ class: 'panel-head' \}, \[el\('h1', \{\}, \[badge\(hint\.line, hint\.mode\)/);
});

/**
 * The parts of app.js that say whether delays come in, with open details of
 * a stop: `map` and `details` take an answer for either, by when it and its
 * realtime data are of.
 */
function delaysOnPage() {
  const page = { now: 1000 };
  const context = {
    state: { realtimeAt: null, hadRealtime: false, askingSince: 0, saidOutage: false, selection: { type: 'station', data: null }, view: 'departures', board: null, extra: [] },
    boardStopData: new Map(), now: () => page.now, Date: { now: () => page.now * 1000 }, givenLive: panel.givenLive, LIVE_MAX_AGE_S: panel.LIVE_MAX_AGE_S, REALTIME_GRACE_MS: 90_000, Boolean, Math,
  };
  const source = [part('function realtimeAge(', '/** The page begins to ask'), part('function heldShown(', '/** How long the open details are without'), part('/**\n * Whether what the open details show', '/** Whether the details say that the connection is lost')].join('\n');
  const { delaysLive, delaysDue } = vm.runInNewContext(`${source}\n({ delaysLive, delaysDue })`, context);
  const { state, boardStopData } = context;
  return Object.assign(page, {
    state, boardStopData,
    map: (realtimeAt) => { state.realtimeAt = realtimeAt; state.hadRealtime ||= realtimeAt !== null; },
    details: (realtimeAt, more = {}) => { state.selection.data = { now: page.now, realtimeAt, ...more }; },
    // whether a departure without a delay has a question mark, and whether the details are asked for again at once
    says: () => [delaysLive(), delaysDue(state.selection)],
  });
}

// The server fetches the realtime feed only while somebody looks: the first
// answers after a pause are without it, and the map's have it before the
// details are due again (#462).
test('a departure has a question mark only in an answer given with realtime data, and details given without are asked for again once there are some', () => {
  const page = delaysOnPage();
  // the first visitor after a pause: neither answer has realtime data, then the map's has
  page.details(null);
  page.map(null);
  assert.deepEqual(page.says(), [false, false]);
  page.now += 3;
  page.map(1000);
  assert.deepEqual(page.says(), [false, true]);
  page.details(1000);
  assert.deepEqual(page.says(), [true, false]);
  // details that have it before the map: as before, a question mark only once the map knows of it, and nothing asked again
  const other = delaysOnPage();
  other.details(990);
  assert.deepEqual(other.says(), [false, false]);
  other.map(990);
  assert.deepEqual(other.says(), [true, false]);
  // back in a tab from the background, sooner than realtime data grow old and later than the server paused: the map's last
  // answer is still held for current when the details' new one comes, without
  other.now += 150;
  other.details(null);
  assert.deepEqual(other.says(), [false, true]);
  // … or after longer; a feed that is renewed again: details given with the old data are asked for again as well
  other.now += 600;
  other.details(990);
  assert.deepEqual(other.says(), [false, false]);
  other.map(other.now - 20);
  assert.deepEqual(other.says(), [false, true]);
  // where the connection is lost they keep what they had, and ask when it is back
  Object.assign(other.state.selection, { failing: true, liveAt: true });
  assert.deepEqual(other.says(), [true, false]);
  // connections whose search has no room wait for their turn; details the page held from before answers said it count as given with
  const more = delaysOnPage();
  more.map(990);
  more.details(null);
  more.state.selection.busy = 1;
  assert.deepEqual(more.says(), [false, false]);
  more.details(undefined);
  assert.deepEqual(more.says(), [true, false]);
});

test('"Alle Linien" has question marks by the answer its lines came with, and a board by those of all its stops (#462)', () => {
  const page = delaysOnPage();
  page.map(990);
  // (the lines of the first answer, which came without realtime data, kept with a later one)
  page.details(990, { lines: [], linesLive: false });
  assert.equal(page.says()[0], true);
  page.state.view = 'lines';
  assert.equal(page.says()[0], false);
  page.details(990, { lines: [], linesLive: true });
  assert.equal(page.says()[0], true);
  page.state.view = 'departures';
  page.state.board = 100;
  page.state.extra = [{ path: 'b' }, { path: 'gone' }];
  page.boardStopData.set('b', { departures: { now: 1000, realtimeAt: null } });
  assert.equal(page.says()[0], false);
  page.boardStopData.set('b', { departures: { now: 1000, realtimeAt: 990 } });
  assert.equal(page.says()[0], true);
  const app = withoutComments(read('app.js'));
  assert.match(app, /data\.lines = selection\.data\.lines;\s*data\.linesLive = selection\.data\.linesLive;/);
  assert.match(app, /\} else if \(data\.lines\) \{\s*data\.linesLive = givenLive\(data\);/);
  // the departures after those listed, which came without it, are asked for again right after the first answer with it
  assert.match(app, /if \(givenLive\(data\) && !givenLive\(before\)\) \{\s*delete selection\.laterAt;\s*selection\.laterSoon = true;\s*\}/);
  assert.match(app, /if \(givenLive\(answer\) && !givenLive\(known\.departures\)\) delete known\.laterAt;/);
});

test('the map\'s answer that brings realtime data asks for the open details at once, one question at a time (#462)', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /const back = !state\.online && !state\.addressPending && \(selection\?\.failing \|\| !selection\?\.loaded\);\s*const due = delaysDue\(selection\) && !selection\.left;\s*if \(selection && !selection\.asking && \(back \|\| due\)\) setTimeout\(loadSelection\);/);
  // (a question under way then, whose answer comes without, is asked again as soon as the map asks for vehicles without a delay)
  assert.match(app, /selection\.laterSoon \? LATER_FIRST_MS : delaysDue\(selection\) \? RETRY_NO_REALTIME_MS : selection\.type === 'journeys' \? JOURNEYS_REFRESH_MS : PANEL_REFRESH_MS;/);
  // what an answer shows once the connection is lost: as it was given
  assert.match(app, /selection\.liveAt = realtimeState\(\) === 'live' && givenLive\(data\);/);
  assert.match(app, /if \(!heldShown\(state\.selection\)\) state\.selection\.liveAt = delaysLive\(\);/);
  // a connection opened from its list, by the answer it came with
  assert.match(app, /answer: \{ now: at, realtimeAt: connection\.noRealtime \? null : data\.realtimeAt, from, to, list: data\.path, path: connection\.path, connection \} \}\);/);
});

test('without a connection, a vehicle whose known way has ended leaves the map and a line, and an open line keeps its vehicles by its stops', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /const placeNow = \(v, time\) => \(beyondKnown\(v, time\) \? openPlace\(v\.id, time\) : positionAt\(v\.knots, time\)\);\s*const beyondKnown = \(v, time\) => !state\.online && time > v\.knots\[v\.knots\.length - 3\];[\s\S]*?const target = placeNow\(v, time\);\s*if \(!target\) continue;/);
  assert.match(app, /const ended = node\.dataset\.track !== undefined && at > track\[track\.length - 3\];\s*if \(ended && node === document\.activeElement\) panel\.focus\(\{ preventScroll: true \}\);\s*node\.hidden = ended;/);
  assert.match(app, /\} else if \(selection\.type === 'line'\) \{/);
  // drawn anew when a day begins, or the service day of what is shown ends (#375); the screen reader's line not left with an
  // older note than the one shown, emptied, which is not read out
  assert.match(app, /dayTurned\(state\.selection, now\(\)\)\) \{\s*showSelection\(\);\s*if \(\$\('panel-said'\)\.textContent !== \(lostSince\(\) \?\? ''\)\) say\(''\);\s*return;\s*\}/);
  assert.match(app, /function dayTurned\(selection, at\) \{\s*const drawn = selection\.drawnAt \?\? at;\s*if \(dayOf\(drawn\) !== dayOf\(at\)\) return true;/);
  assert.match(app, /const ends = \[data\.today\?\.last, data\.linesDay\?\.last, data\.facts\?\.last\]\.filter\(\(last\) => last >= drawn\);\s*return ends\.some\(\(last\) => last < at\);/);
  assert.match(app, /day: dayOf, dayStart: dayStartOf,/);
  // ("nicht in 24 h" only as far as the departures held reach, the server's two hours)
  assert.match(app, /const LATER_S = 7200;/);
  // a board says it too, after its rows or alone
  assert.match(app, /const lost = state\.selection\?\.failing && !heldMore \? toDom\(whenBack\(drawing\(\)\)\) : null;/);
});

test('what a board block says where it has no rows is as large and as dark as rows, and starts where they do (#374)', () => {
  const app = withoutComments(read('app.js'));
  const css = read('style.css');
  // each message that stands in place of the rows is marked: departures that did not load, a stop not in the timetable,
  // that more come once the connection is back, that there are none
  assert.match(app, /const alone = \(node\) => \{\s*node\.classList\.add\('alone'\);\s*return node;\s*\};/);
  assert.match(app, /const notYet = \[\.\.\.gone, alone\(el\('p', \{ class: 'panel-empty', text: t\('panel\.loadFailed'\) \}\)\)\];/);
  assert.match(app, /if \(!shown\.length\) \{\s*if \(state\.selection\?\.failing && block\.some\(\(entry\) => !entry\.known\?\.gone\)\) return notYet;\s*return block\.every\(\(entry\) => entry\.known\?\.gone\) \? gone\.map\(alone\) : gone;\s*\}/);
  assert.match(app, /if \(!rows\.length\) return \[\.\.\.gone, alone\(lost \?\? el\('p', \{ class: 'panel-empty', text: t\('departures\.none'\) \}\)\)\];\s*return \[\.\.\.gone, el\('ul', \{ class: `board-rows times-\$\{times\}` \}, rows\), lost\]\.filter\(Boolean\);/);
  // (in the text's colour and the block's own size, which is its rows'; flush, as is the line below rows, which stays grey)
  assert.match(css, /\.board-block > \.panel-empty \{ padding-left: 0; padding-right: 0; \}\n\.board-block > \.alone \{ color: var\(--text\); font-size: 1em; text-wrap: balance; \}/);
  assert.match(css, /\.panel-empty \{ padding: 14px; color: var\(--text-muted\); margin: 0; \}/);
  // (the details keep their empty lists as they are: the rule is the board's alone)
  assert.equal((css.replace(/\/\*[\s\S]*?\*\//g, '').match(/\.alone\b/g) ?? []).length, 1);
});

test('a start without a connection opens what the page holds for its address, saying that it connects; the app at the map opens what was open (#362)', () => {
  const app = withoutComments(read('app.js'));
  const sw = read('sw.js');
  // the service worker marks the page it keeps as it serves it, at the address of details and at the map
  assert.match(sw, /const KEPT_MARK = '<meta name="netnou-kept" content="">';/);
  assert.match(sw, /if \(request\.mode === 'navigate' && \(path === '\.\/' \|\| \/\^\(stop\|line\|trip\|c\)\\\/\/\.test\(path\)\)\) \{\s*event\.respondWith\(start\(event, path, url\)\);/);
  assert.match(sw, /return keptPage\(kept, path === '\.\/' \? '' : `<base href="\$\{'\.\.\/'\.repeat\(path\.split\('\/'\)\.length - 1\)\}">\\n {2}`\);/);
  // (with the headers it was kept with, its security policy among them)
  assert.match(sw, /const headers = new Headers\(kept\.headers\);\s*headers\.delete\('Content-Length'\);\s*headers\.delete\('Content-Encoding'\);/);
  assert.match(app, /const KEPT = Boolean\(document\.querySelector\('meta\[name="netnou-kept"\]'\)\);/);
  assert.match(app, /if \(KEPT\) startHeld\(\)\.finally\(recallHeld\);\s*else setTimeout\(recallHeld, 2000\);/);
  // (a stop without a place of its own placed by its answer; a 404 for what is held asks the address again)
  assert.match(app, /const \{ lat, lon \} = selection\.at \?\? selection\.data \?\? \{\};/);
  assert.match(app, /if \(res\.status === 404\) \{\s*hideQuestion\(true\);[^}]*state\.selection = null;\s*openAddress\(\);\s*return;\s*\}/);
  // what is held opens as Back without a connection opens it, saying that the page connects, until its first answer or failure
  assert.match(app, /const lost = connectionLost\(\);\s*restoreHeld\(entry, path, lost, !lost\);\s*placeSent\(entry\.selection\);/);
  // (at the address of a stop by its name and place, as a favourite's link has it, the stop held under its own address, which
  // takes that one's place)
  assert.match(app, /const held = \(await heldDetails\(path\)\) \?\? \(atMap \? null : await heldStopStored\(path\)\);/);
  assert.match(app, /const held = visited\.get\(path\) \?\? heldStop\(\[\.\.\.visited\.values\(\)\], path\);/);
  assert.match(app, /const own = held\.selection\.path \?\? path;\s*if \(own !== path\) stepHeld = true;\s*restore\(held, own, \.\.\.more\);/);
  // (drawn as held, as where the connection is lost, while it connects: only the note tells them apart, its dot grey)
  assert.match(app, /return Boolean\(selection\?\.failing \|\| selection\?\.connecting\);/);
  assert.match(app, /lost: heldShown\(\), laterKnown: !heldShown\(\) \|\| !\(now\(\) - shownAt\(state\.selection\) > LATER_S\), staleS: STALE_S \};/);
  assert.match(read('style.css'), /\.panel-head \.notes \.connection\.connecting \.dot \{ background: var\(--delay-none\); \}/);
  // (an error answer ends the waiting: an address gone says so)
  assert.match(app, /\} else if \(heldShown\(selection\) \|\| [^\n]*\) \{[^]*?\}\s*disconnected\(selection\);/);
  assert.match(app, /const lost = !connecting && \(lostNow \|\| connectionLost\(\) \|\| Boolean\(state\.selection\?\.failing\)\);\s*back\.selection\.connecting = connecting;/);
  assert.match(app, /selection\.liveAt = realtimeState\(\) === 'live' && givenLive\(data\);\s*if \(selection\.connecting && !selection\.failing\) say\(''\);\s*selection\.connecting = false;/);
  assert.match(app, /selection\.failing = true;\s*selection\.connecting = false;/);
  // at the map, what was open last, where any of it lies ahead
  assert.match(app, /const fits = held && readBoard\(location\.search\) === null && \(atMap \|\| asked === choiceValue\(held\.lines \?\? \[\]\)\);\s*if \(fits && \(!atMap \|\| stillAhead\(held\)\)\) \{/);
  // each answer stored, not a board's nor a list from a trip's arrival (#428), with which address is open, the map alone too; the area with the server's clock
  assert.match(app, /if \(entry\.board === null && selection\.type !== 'journeys' && !selection\.arrival && !selection\.near\) holdDetails\(path, \{ \.\.\.entry, selection: storable\(selection\) \}\);/);
  assert.match(app, /showAddress\('', null\);\s*holdLast\(''\);/);
  assert.match(app, /holdArea\(area, state\.clockOffset\);/);
  assert.match(app, /const VISITED = HELD;/);
  assert.match(read('locales/de.js'), /'panel\.connecting': 'Stand \{time\} · Verbinde …',\s*'panel\.connectingStale': 'Stand \{time\} · Verbinde … · Verspätungen veraltet',/);
  assert.match(read('locales/en.js'), /'panel\.connecting': 'As of \{time\} · connecting …',[^]*'panel\.connectingStale': 'As of \{time\} · connecting … · delays not current',/);
});

test('the vehicle of an open trip stays in sight: a tap glides it into the middle, steps follow it, a glide brings it back from the edge, until the map is dragged by hand (#411)', () => {
  const app = withoutComments(read('app.js'));
  // kept in sight from when its trip opens: one tapped on the map is there and glides at once, with the ring closing in
  // on it; one opened elsewhere only once it comes
  assert.match(app, /select\('trip', hit\.vehicle\.id, \{[^\n]*\}\);\s*keepInSight\(state\.selection, true\);\s*return true;/);
  assert.match(app, /state\.selection = \{ type, id, data: null, [^;]*\.\.\.more, back \};\s*keepInSight\(state\.selection\);/);
  assert.match(app, /state\.selection = back\.selection;\s*keepInSight\(state\.selection\);/);
  assert.match(app, /sight = selection\?\.type === 'trip' \? \{ selection, seen, now: seen, rests: 0, spot: null, stepped: 0, gripped: seen \? performance\.now\(\) : 0 \} : null;\s*if \(seen\) sightSeen\(\);/);
  assert.match(app, /const gap = RING_GAP \+ sightGrip\(\);/);
  assert.match(app, /if \(left <= 0 \|\| calmMotion\(\)\) return 0;\s*askDraw\(\);\s*return SIGHT_GRIP_PX \* left \* left;/);
  assert.match(app, /if \(!sight\.seen\) \{\s*if \(!chosenIn\(place, \[0, 0\]\)\) return;\s*sightSeen\(\);\s*sight\.spot \?\?= \[place\.at\.x, place\.at\.y\];\s*sight\.stepped = performance\.now\(\);\s*\}/);
  // (a tap on the open trip's own vehicle keeps it in sight again, without loading its details anew)
  assert.match(app, /if \(open\?\.type === 'trip' && open\.id === hit\.vehicle\.id && open\.loaded && !open\.failing && !panel\.hidden\) \{\s*keepInSight\(open, true\);\s*return true;\s*\}/);
  // looked at with every frame, last, and left alone while the map moves, in the rest after a glide, while the sheet or
  // the card is pulled, a pointer is down on the map (a move of the map would cancel its gesture) or a board is up
  assert.match(app, /nextFrame\(\);\s*glideToChosen\(\);\s*\}/);
  assert.match(app, /if \(!sight \|\| map\.isMoving\(\) \|\| performance\.now\(\) < sight\.rests\) return;/);
  assert.match(app, /if \(panel\.classList\.contains\('dragging'\) \|\| \$\('controls'\)\.classList\.contains\('dragging'\) \|\| sightHeld\.size\) return;/);
  assert.match(app, /for \(const type of \['pointerup', 'pointercancel'\]\) window\.addEventListener\(type, \(event\) => sightHeld\.delete\(event\.pointerId\), true\);/);
  assert.match(app, /if \(!sight \|\| sight\.selection !== state\.selection \|\| state\.board !== null\) return null;/);
  assert.match(app, /const \{ padding, fits \} = freeMap\(\);\s*if \(!fits\) return null;/);
  // a step once it is 24 px on and the last glide began 5 s ago, sooner where it would go further than a third of the
  // free map's shorter side, 2 s at the least; under reduced motion none, only the tap and the band
  assert.match(app, /const SIGHT_STEP_PX = 24;/);
  assert.match(app, /const SIGHT_BEAT_MS = \[2000, 5000\];/);
  assert.match(app, /const SIGHT_STRIDE = 1 \/ 3;/);
  assert.match(app, /const stride = SIGHT_STRIDE \* Math\.min\(place\.room\.right - place\.room\.left, place\.room\.bottom - place\.room\.top\);\s*const beat = Math\.max\(SIGHT_BEAT_MS\[0\], Math\.min\(SIGHT_BEAT_MS\[1\], 1000 \* stride \/ speed\)\);/);
  assert.match(app, /const step = sight\.spot && !sight\.now && !calmMotion\(\) && performance\.now\(\) >= sight\.stepped \+ beat\s*&& Math\.hypot\(place\.at\.x - sight\.spot\[0\], place\.at\.y - sight\.spot\[1\]\) >= SIGHT_STEP_PX;/);
  assert.match(app, /const quick = sight\.now \|\| sightDue\(place\);\s*if \(!quick && !step\) return;\s*sight\.now = false;/);
  // the tap and the band glide quickly (1.5 ms a pixel, 300 to 800 ms); a step slowly (6 ms a pixel, 300 to 1000 ms),
  // easing in and out; each puts the vehicle where it is to be as it ends; the next step counted from where it begins,
  // the rest from where it ends
  assert.match(app, /const \[least, most, perPx\] = quick \? \[\.\.\.SIGHT_GLIDE_MS, 1\.5\] : \[\.\.\.SIGHT_STEP_MS, 6\];/);
  assert.match(app, /const SIGHT_STEP_MS = \[300, 1000\];/);
  assert.match(app, /const easing = quick \? undefined : \(t\) => \(t < 0\.5 \? 2 \* t \* t : 1 - 2 \* \(1 - t\) \* \(1 - t\)\);/);
  assert.match(app, /const \[ax, ay\] = duration \? sightAhead\(place, duration \/ 1000, time\) : \[0, 0\];/);
  assert.match(app, /kept\.stepped = performance\.now\(\);\s*kept\.rests = performance\.now\(\) \+ duration \+ SIGHT_REST_MS;\s*map\.once\('moveend', \(\) => \{\s*kept\.rests = Math\.min\(kept\.rests, performance\.now\(\) \+ SIGHT_REST_MS\);\s*\}\);/);
  // the band: 44 px at least, a quarter of a side at most; a side too short for room inside it has none, and puts the
  // vehicle back with its mark inside
  assert.match(app, /const SIGHT_BAND_PX = 44;/);
  assert.match(app, /const band = Math\.min\(wide, 0\.25 \* size\);\s*return size - 2 \* band >= SIGHT_REST_PX \? \[band, band\] : \[0, Math\.min\(SIGHT_MARK_PX, 0\.25 \* size\)\];/);
  // only where it is off the free map or heads into the band: not at the edge it comes from
  assert.match(app, /if \(chosenIn\(place, band\)\) return false;\s*if \(!chosenIn\(place, \[0, 0\]\)\) return true;\s*const \[dx, dy\] = sightAhead\(place, SIGHT_STEP_S\);/);
  // its way over the next minute in the middle, as much of it from now on as fits, cut where it meets the band; the map
  // moves by as much, the centre said for a jump where motion is reduced (which keeps no offset)
  assert.match(app, /for \(let s = SIGHT_STEP_S; s <= SIGHT_LEAD_S; s \+= SIGHT_STEP_S\) way\.push\(sightAhead\(place, s, time\)\);/);
  assert.match(app, /const most = Math\.max\(0, to - from - 2 \* inset\[axis\] - 2\);/);
  assert.match(app, /if \(Math\.max\(high, d\) - Math\.min\(low, d\) > most\) \{\s*if \(d > high\) high = low \+ most;\s*else low = high - most;\s*break;/);
  assert.match(app, /map\.easeTo\(\{ center: map\.unproject\(\[centre\.x \+ at\.x \+ ax - x, centre\.y \+ at\.y \+ ay - y\]\), duration, \.\.\.\(easing && \{ easing \}\) \}\);/);
  assert.match(app, /const duration = far > Math\.hypot\(viewSize\.x, viewSize\.y\) \? 0 : /);
  // a move by hand (a finger, the mouse, an arrow key) that drags the map ends it, but not a slip of 8 px with the
  // mouse or 12 with a finger, and so does one after which the map would glide for it at once; a zoom goes on from
  // where it left the vehicle, also while its kind is off; a zoom around it with the map's buttons goes on also where it
  // leaves it in the band heading out; closing and the own position end it. (The map as the first finger came down: a
  // drag has moved it a little before it says so.)
  assert.match(app, /const SIGHT_SLIP_PX = \{ mouse: 8, other: 12 \};/);
  assert.match(app, /map\.getCanvasContainer\(\)\.addEventListener\('pointerdown', \(event\) => \{\s*if \(!sightHeld\.size\) held = \{ zoom: map\.getZoom\(\), bearing: map\.getBearing\(\), centre: map\.getCenter\(\), slip: SIGHT_SLIP_PX\[event\.pointerType === 'mouse' \? 'mouse' : 'other'\] \};\s*sightHeld\.add\(event\.pointerId\);\s*\}, true\);/);
  assert.match(app, /grabbed = sight\?\.seen \? \(sightHeld\.size \? held : \{ zoom: map\.getZoom\(\), bearing: map\.getBearing\(\), centre: map\.getCenter\(\), slip: 0 \}\) : null;/);
  assert.match(app, /const zoomed = from !== null && zoomedOrTurned\(from\);\s*const \[was, is\] = from \? \[map\.project\(from\.centre\), map\.project\(map\.getCenter\(\)\)\] : \[\];\s*const slipped = from !== null && !zoomed && Math\.hypot\(was\.x - is\.x, was\.y - is\.y\) <= from\.slip;\s*if \(slipped\) return;\s*if \(!place \|\| \(!event\.aroundChosen && \(!zoomed \|\| sightDue\(place\)\)\)\) \{\s*sight = null;\s*return;\s*\}\s*sight\.spot = \[place\.at\.x, place\.at\.y\];\s*sight\.stepped = performance\.now\(\);/);
  assert.match(app, /map\.panBy\(\[next\.x - at\.x, next\.y - at\.y\], \{ duration: 150 \}, \{ originalEvent: event \}\);/);
  assert.match(app, /state\.selection = null;\s*sight = null;/);
  assert.match(app, /function toggleLocating\(\) \{\s*sight = null;/);
  // (following the visitor ends once the vehicle has been on the free map, not before)
  assert.match(app, /function sightSeen\(\) \{\s*sight\.seen = true;\s*if \(!state\.follow\) return;\s*state\.follow = false;\s*showLocating\(\);\s*\}/);
  // the map's + and − zoom around it while it is followed on the free map, as a pinch on it does
  assert.match(app, /const button = event\.target\.closest\?\.\('\.maplibregl-ctrl-zoom-in, \.maplibregl-ctrl-zoom-out'\);\s*const place = button && sight\?\.seen && sightPlace\(\);/);
  assert.match(app, /if \(button\.classList\.contains\('maplibregl-ctrl-zoom-in'\)\) map\.zoomIn\(\{ around \}, \{ originalEvent: event, aroundChosen: true \}\);\s*else map\.zoomOut\(\{ around \}, \{ originalEvent: event, aroundChosen: true \}\);\s*\}, true\);/);
  // … or around the visitor, where the map follows them
  assert.match(app, /const on = place && chosenIn\(place, \[0, 0\]\) \? place\.v : button && state\.follow \? state\.position : null;/);
  // the sheet at rest does not move the map for it a second way
  assert.match(app, /if \(state\.chosenAt && state\.selection && sight\?\.selection !== state\.selection\) clearOfSheet\(state\.chosenAt\.y\);/);
});

test('a card at the edge of the map points to the open trip\'s vehicle or the open stop while it is out of sight, in the words of its details, and brings the map back to it (#411)', () => {
  const app = withoutComments(read('app.js'));
  const css = read('style.css');
  // a button after the map and before its buttons, put up, moved and taken away with every frame
  assert.match(app, /const pointer = el\('button', \{ type: 'button', class: 'pointer' \}, \[el\('span', \{ class: 'what', dir: 'auto' \}\), icon\(mdiArrowRight\)\]\);/);
  assert.match(app, /map\.getCanvasContainer\(\)\.after\(pointer\);/);
  assert.match(app, /placePointer\(\);\s*nextFrame\(\);/);
  // what it points to: the vehicle of an open trip whose kind is shown, unless the map follows it by itself (a hand may
  // hold the map), or an open stop; not on a board, a wall or a fixed map, nor where the free map is given up
  assert.match(app, /if \(!selection \|\| FIXED \|\| state\.display \|\| state\.board !== null \|\| panel\.hidden\) return null;/);
  // nor while what the search found or the settings hang over the map
  assert.match(app, /if \(\$\('search'\)\.classList\.contains\('open'\) \|\| !\$\('settings'\)\.hidden\) return null;/);
  assert.match(app, /if \(sight\?\.selection === selection && sight\.seen && !sightHeld\.size\) return null;/);
  assert.match(app, /if \(!v \|\| v\.lat === null \|\| !state\.enabled\.has\(v\.mode\)\) return null;/);
  assert.match(app, /const \{ padding, fits, margin \} = freeMap\(\);\s*if \(!fits\) return null;/);
  // only once it is wholly out of sight, its mark and all: off the screen, under the header card or the details (not
  // merely off the free map); and gone again only once it is 16 px into sight; a trip's not before its details came
  assert.match(app, /const seen = Math\.min\(at\.x, viewSize\.x - at\.x, at\.y, viewSize\.y - at\.y, outsideOf\(coverOf\(\$\('controls'\)\), at\), outsideOf\(coverOf\(panel\), at\)\);\s*if \(pointer\.hidden \? seen > -target\.reach : seen > POINTER_BACK_PX\) return null;/);
  assert.match(app, /const POINTER_BACK_PX = 16;/);
  assert.match(app, /if \(!selection\.loaded && !selection\.failing\) return null;/);
  assert.match(app, /return \{ left: left <= 0 \? -Infinity : left, top: top <= 0 \? -Infinity : top, right: right >= viewSize\.x \? Infinity : right, bottom: bottom >= viewSize\.y \? Infinity : bottom \};/);
  // the line in its badge as a rider says it ("Bus 84"), or the stop's mark and name; heard and shown as "Jump to …"
  assert.match(app, /shown: \(\) => \[toDom\(badgeOf\(`\$\{said\.charAt\(0\)\.toUpperCase\(\)\}\$\{said\.slice\(1\)\}`, v\.mode\)\)\]/);
  assert.match(app, /toDom\(stopSign\(modes, modes\[0\], loved\)\)\] : \[\]\), el\('span', \{ class: 'name', text: data\.name \}\)\]/);
  assert.match(app, /const name = t\('map\.pointer', \{ name: target\.said \}\);\s*pointer\.setAttribute\('aria-label', name\);\s*pointer\.title = name;/);
  // the map that is seen: the screen but for the free map's margin and the header card and the details only where they
  // are (each going on past the screen's edge where it reaches it), as below the header card or below short details on
  // a wide screen; a gap of less than four margins between two cards, and the shallower goes on across (the header card
  // on a phone held sideways or a tablet); less map than the card's height below or above one, and it goes on to that edge
  assert.match(app, /const cardsOver = \[\$\('controls'\), panel\]\.map\(\(node\) => node\.getBoundingClientRect\(\)\)\.filter\(\(r\) => r\.width && r\.height\)\.map\(\(r\) => inMap\(r, margin\)\);/);
  assert.match(app, /const edge = \{ left: margin, top: margin, right: viewSize\.x - margin, bottom: viewSize\.y - margin \};/);
  assert.match(app, /const cards = cardsOver\.map\(\(r\) => \(\{ left: r\.left <= edge\.left \? -Infinity : r\.left, top: r\.top <= edge\.top \? -Infinity : r\.top, right: r\.right >= edge\.right \? Infinity : r\.right, bottom: r\.bottom >= edge\.bottom \? Infinity : r\.bottom \}\)\);/);
  assert.match(app, /if \(!\(a\.left < b\.left && b\.left - a\.right < 4 \* margin && a\.top < b\.bottom && b\.top < a\.bottom\)\) continue;\s*const band = shallower\(a, b\);\s*if \(band\) Object\.assign\(band, \{ left: -Infinity, right: Infinity, widened: true \}\);/);
  assert.match(app, /if \(edge\.bottom - card\.bottom < POINTER_TALL_PX\) card\.bottom = Infinity;\s*if \(card\.top - edge\.top < POINTER_TALL_PX\) card\.top = -Infinity;/);
  assert.match(app, /const POINTER_TALL_PX = 44;/);
  // where the way from the middle of the free map reaches the screen's edge, and where a card covers that, round that
  // card to its inner side, step for step: round a corner card as seen from beyond its outer corner, across its shorter
  // way (tall details: beside them at about that height, the last third round their corner; the header card: below
  // it; one about as tall as wide from between), from a card across the screen or down a whole side straight out; so
  // no jump
  assert.match(app, /const middle = \{ x: \(room\.left \+ room\.right\) \/ 2, y: \(room\.top \+ room\.bottom\) \/ 2 \};/);
  assert.match(app, /const share = Math\.max\(0, Math\.min\(1, byX, byY\)\);/);
  assert.match(app, /const tall = Math\.min\(Math\.max\(\(size\.y \/ size\.x - 0\.75\) \/ 0\.5, 0\), 1\);\s*const from = \{ x: corner\.x \+ out\.x \* size\.x \* \(1 \+ 2 \* tall\), y: corner\.y \+ out\.y \* size\.y \* \(3 - 2 \* tall\) \};/);
  assert.match(app, /if \(\(atUpright - corner\.y\) \* out\.y >= 0\) return \{ x: corner\.x, y: atUpright, side: sideX \};\s*return \{ x: dy \? from\.x \+ \(\(corner\.y - from\.y\) \/ dy\) \* dx : x, y: corner\.y, side: sideY \};/);
  // (round a card as it is before one widened across the screen: details beside the header card on a tablet)
  assert.match(app, /const under = cards\.filter\(\(c\) => c\.left < spot\.x && spot\.x < c\.right && c\.top < spot\.y && spot\.y < c\.bottom\);\s*const card = under\.find\(\(c\) => !c\.widened\) \?\? under\[0\];\s*if \(!card\) break;\s*\[spot, into\] = \[round\(card, spot\), card\];/);
  // its outer side on that edge, its middle there, but round a card's inner corner its corner slides onto that corner;
  // at most 85 % of the seen map's width there at a top or foot, 75 % at a side; 8 px clear of the map's buttons and
  // notes; not put up in the middle of a glide or a flight; a jump of more than its height glides (not with reduced motion)
  assert.match(app, /const wide = Math\.floor\(\(across \? POINTER_WIDE\.across : POINTER_WIDE\.side\) \* \(to - from\)\);/);
  assert.match(app, /let clear = \[\.\.\.cards, \.\.\.notes\];/);
  // (nearer to all of them where nothing is free as far from them as that, as below the card unfolded on a phone held
  // sideways, #424; else as it was)
  assert.match(app, /if \(hitAt\(\[x, y\]\)\) \{\s*const apart = clear;\s*const less = .*;\s*clear = \[\.\.\.cardsOver\.map\(less\(margin - POINTER_CLOSE_PX\)\), \.\.\.notes\.map\(less\(POINTER_CLEAR_PX - POINTER_CLOSE_PX\)\)\];\s*const has = !fresh && pointed\.goal;\s*const nearer = has && onScreen\(has\) && !hitAt\(has\) \? has : settled\(start\);\s*if \(hitAt\(nearer\)\) clear = apart;\s*else \[x, y\] = nearer;\s*\}/);
  assert.match(app, /let x = spot\.side === '-x' \? spot\.x - w : spot\.side === '\+x' \? spot\.x : spot\.x - w \/ 2;\s*let y = spot\.side === '-y' \? spot\.y - h : spot\.side === '\+y' \? spot\.y : spot\.y - h \/ 2;/);
  assert.match(app, /if \(across\) x \+= Math\.max\(0, 1 - Math\.abs\(corner\.x - spot\.x\) \/ w\) \* \(\(corner\.x === into\.right \? corner\.x : corner\.x - w\) - x\);\s*else y \+= Math\.max\(0, 1 - Math\.abs\(corner\.y - spot\.y\) \/ h\) \* \(\(corner\.y === into\.bottom \? corner\.y : corner\.y - h\) - y\);/);
  // (off a button or note: a way clear of everything where there is one, not from one button onto the next and back;
  // a way onto something else counts with its own next step)
  assert.match(app, /const open = free\.flatMap\(\(way\) => \(hitAt\(way\) \? waysOff\(way, hitAt\(way\)\)\.filter\(onScreen\) : \[way\]\)\)\.filter\(\(way\) => !hitAt\(way\)\);/);
  assert.match(app, /place = \(open\.length \? open : free\.length \? free : ways\)\.reduce\(/);
  // (a jump of where it goes glides there from where it was: the rest of the way an offset that comes down to nothing,
  // so the glide ends on where it goes even as that moves on; not where what it points to moved about as far, as in a
  // quick pan; not with reduced motion)
  assert.match(app, /const moved = pointed\.at \? Math\.hypot\(at\.x - pointed\.at\[0\], at\.y - pointed\.at\[1\]\) : 0;/);
  assert.match(app, /else if \(pointed\.goal && !calmMotion\(\) && Math\.hypot\(goal\[0\] - pointed\.goal\[0\], goal\[1\] - pointed\.goal\[1\]\) - moved > POINTER_TALL_PX\) \{/);
  assert.match(app, /const \[offX = 0, offY = 0\] = getComputedStyle\(pointer\)\.translate\.split\(' '\)\.map\(\(part\) => parseFloat\(part\) \|\| 0\);/);
  assert.match(app, /\[pointed\.goal, pointed\.at\] = \[goal, \[at\.x, at\.y\]\];/);
  assert.match(app, /pointer\.animate\(\[\{ translate: rest \}, \{ translate: '0px 0px' \}\], \{ duration: POINTER_GLIDE_MS, easing: 'ease-out' \}\);/);
  assert.match(app, /if \(fresh\) for \(const glide of pointer\.getAnimations\(\)\) glide\.cancel\(\);/);
  assert.match(app, /const POINTER_GLIDE_MS = 250;/);
  assert.match(app, /const POINTER_WIDE = \{ across: 0\.85, side: 0\.75 \};/);
  assert.match(app, /const POINTER_CLEAR_PX = 8;/);
  assert.match(app, /\.\.\.map\.getContainer\(\)\.querySelectorAll\('\.maplibregl-ctrl'\), \.\.\.document\.querySelectorAll\('\.tip:not\(\[hidden\]\), \.facing-hint:not\(\[hidden\]\)'\)/);
  assert.match(app, /const fresh = pointer\.hidden;\s*if \(fresh && map\.isMoving\(\) && !movedByHand && !facing\.turn\) return;/);
  // … and above or below the visitor where the map follows them, on the side it is on until the other is clearly nearer
  assert.match(app, /const own = state\.follow && state\.position \? ownBox\(\) : null;/);
  assert.match(app, /const cost = \(\{ at, place \}\) => far\(place, \[x, y\]\) - \(at === pointed\.side \? POINTER_TALL_PX : 0\);/);
  // the arrow at the end that faces it, which changes only a quarter of the card past its middle, turned as the way
  // from the arrow to it goes
  assert.match(app, /const lean = fresh \? 0 : w \/ 4;\s*const right = pointer\.classList\.contains\('leftward'\) \? at\.x > middleX \+ lean : at\.x >= middleX - lean;\s*pointer\.classList\.toggle\('leftward', !right\);/);
  assert.match(app, /const arrow = \{ x: right \? x \+ w - POINTER_ARROW_PX : x \+ POINTER_ARROW_PX, y: y \+ h \/ 2 \};\s*pointer\.lastChild\.style\.transform = `rotate\(\$\{Math\.atan2\(at\.y - arrow\.y, at\.x - arrow\.x\)\.toFixed\(3\)\}rad\)`;/);
  // (the middle of the arrow from the card's end: its border, its padding and half the arrow)
  assert.match(app, /const POINTER_ARROW_PX = 21;/);
  assert.match(css, /\.pointer \{[^}]*padding: 0 12px;[^}]*border: 1px solid var\(--border\);/);
  assert.match(css, /\.pointer \.icon \{ width: 16px; height: 16px; \}/);
  // pressed: a vehicle followed again from a quick glide, a stop glided into the middle; the keyboard goes on to the map
  assert.match(app, /map\.stop\(\);\s*if \(state\.selection\.type === 'trip'\) \{\s*keepInSight\(state\.selection, true\);/);
  assert.match(app, /const keys = document\.activeElement === pointer && pointer\.matches\(':focus-visible'\);\s*pointer\.hidden = true;\s*if \(keys\) map\.getCanvas\(\)\.focus\(\);/);
  // as high as a finger needs, in the colours of the cards
  assert.match(css, /\.pointer \{[^}]*height: 44px;[^}]*background: var\(--bg\);[^}]*box-shadow: var\(--shadow\);/);
  assert.match(css, /\.pointer\.leftward \{ flex-direction: row-reverse; \}/);
});

// #418: the map can be turned, and what was made for a map with north up goes on
test('the map can be turned by hand, and a button turns it back to north', () => {
  const app = withoutComments(read('app.js'));
  const css = read('style.css');
  // it stays flat, goes to north by itself close to it, and turns only with a map whose names are not part of pictures
  // and where somebody operates it
  assert.match(app, /dragRotate: false,\s*pitchWithRotate: false,\s*bearingSnap: 0,\s*touchPitch: false,\s*maxPitch: 0,/);
  assert.match(app, /setMapStyle\(area\);\s*mayTurn\(Boolean\(area\.styleUrl\)\);/);
  assert.match(app, /turnable = drawnMap && styleThere && !FIXED;\s*if \(turnable\) \{\s*map\.dragRotate\.enable\(\);\s*map\.touchZoomRotate\.enableRotation\(\);\s*\} else \{\s*map\.dragRotate\.disable\(\);\s*map\.touchZoomRotate\.disableRotation\(\);\s*endFacing\(\);\s*if \(map\.getBearing\(\)\) map\.setBearing\(0\);/);
  // the button: on top of the map's others, there only while the map is turned; the keyboard on it goes on to the map
  assert.match(app, /map\.addControl\(fullscreenControl, 'bottom-right'\);\s*map\.addControl\(northControl, 'bottom-right'\);/);
  assert.match(app, /const keys = hidden && document\.activeElement === northButton && northButton\.matches\(':focus-visible'\);\s*northGroup\.hidden = hidden;\s*if \(keys\) map\.getCanvas\(\)\.focus\(\);/);
  assert.match(app, /\.maplibregl-ctrl-bottom-right > \.maplibregl-ctrl-group:not\(\[hidden\]\)'\)\];\s*if \(!groups\.length\) return;/);
  // … and where the header card leaves room for the others alone, it stands beside them
  assert.match(app, /const fits = \(group\) => boxes\.get\(group\)\.top \+ moved\.y >= belowCard\(\);/);
  assert.match(app, /if \(beside\) move\(northGroup, \{ x: beside\.left - gap - north\.right, y: beside\.top - north\.top \+ moved\.y \}\);\s*northGroup\.style\.visibility = beside \? '' : 'hidden';/);
  // … its half to the north told from the other by more than its colour
  assert.match(css, /\.needle \.north \{ fill: var\(--north\); \}/);
  assert.match(css, /\.needle \.south \{ fill: none; stroke: currentColor;/);
  // MapLibre by itself turns the map back to north to fit a section: only fitMap and the first view ask it to
  assert.match(app, /const fitMap = \(bounds, options\) => map\.fitBounds\(bounds, \{ bearing: map\.getBearing\(\), \.\.\.options \}\);/);
  assert.equal(app.match(/map\.fitBounds\(/g).length, 2);
  // turning it by hand does not end the following of the visitor's own position, as zooming does not
  assert.match(app, /if \(!state\.follow \|\| !state\.position \|\| !event\.originalEvent \|\| map\.isZooming\(\) \|\| map\.isRotating\(\)\) return;/);
  // … nor where the two fingers dragged it a little first; a position that comes meanwhile waits until they are off, and
  // until the map has turned
  assert.match(app, /if \(heldBack && !sightHeld\.size\) \{\s*heldBack = false;\s*if \(state\.follow && state\.position\) centreOnPosition\(\);/);
  assert.match(app, /if \(event\.originalEvent\.touches\?\.length > 1\) \{\s*twoFingers = \{ zoom: map\.getZoom\(\), bearing: map\.getBearing\(\) \};\s*return;/);
  assert.match(app, /if \(from && state\.follow && !zoomedOrTurned\(from\)\) \{\s*state\.follow = false;\s*showLocating\(\);/);
  assert.match(app, /else if \(sightHeld\.size \|\| map\.isRotating\(\)\) heldBack = true;\s*else centreOnPosition\(\);/);
  assert.match(app, /const zoomedOrTurned = \(from\) => Math\.abs\(map\.getZoom\(\) - from\.zoom\) >= 0\.01 \|\| Math\.abs\(map\.getBearing\(\) - from\.bearing\) >= 0\.5;/);
  // Shift and the arrow keys turn it, and the page says so where they do
  assert.match(app, /el\('span', \{ text: t\('map\.keysTurn'\) \}\)/);
  assert.match(app, /mapKeys\.querySelector\('\.turn'\)\.hidden = !turnable;/);
  assert.match(app, /\$\('map-keys'\)\.textContent = \[t\('map\.keys'\), turnable && t\('map\.keysShift'\)\]/);
  assert.match(app, /if \(!by \|\| !event\.shiftKey \|\| event\.altKey \|\| event\.ctrlKey \|\| event\.metaKey \|\| !turnable \|\| !keysOnMap\(\)\) return false;/);
  // which way it is turned is neither kept nor in an address
  assert.match(app, /saveSetting\('view', \{ lat: center\.lat, lon: center\.lng, zoom: map\.getZoom\(\) \}\);/);
});

/** The part of app.js from one text up to another. */
function part(from, to) {
  const app = read('app.js');
  const start = app.indexOf(from);
  assert.ok(start >= 0 && app.indexOf(to, start) > start, from);
  return app.slice(start, app.indexOf(to, start));
}
/** The constants of app.js with these names. */
const constants = (names) => names.map((name) => part(`const ${name} = `, ';') + ';');

/**
 * Puts the map's buttons where the code of app.js puts them among the cards on
 * a screen, boxes as [left, top, right, bottom], and says where each is: its
 * left and top edge, or null where it is hidden. They stand in their corner
 * with the zoom at the foot.
 * @param foot how far above the edge of the screen that is
 * @param before the header card as it was when they were placed once before
 * @param glides how high the card is unfolded, while it glides there or back
 */
function buttonsPlaced({ size: [width, height], card, before = null, glides = 0, details = null, board = null, rtl = false, screen = 'low', notch = 0, foot = 50, full = true, north = true }) {
  const rect = ([left, top, right, bottom]) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
  const right = width - notch - 10;
  const groups = [];
  const names = [];
  let bottom = height - foot;
  for (const [name, high, there] of [['zoom', 80, true], ['locate', 40, true], ['full', 40, full], ['north', 40, north]]) {
    if (!there) continue;
    const natural = [right - 40, bottom - high, right, bottom];
    const group = {
      style: {},
      getBoundingClientRect() {
        const [x, y] = this.style.transform ? this.style.transform.match(/-?[\d.]+/g).map(Number) : [0, 0];
        return rect([natural[0] + x, natural[1] + y, natural[2] + x, natural[3] + y]);
      },
    };
    groups.unshift(group);
    names.unshift(name);
    bottom -= high + 10;
  }
  let seen = before ?? card;
  const controls = { getBoundingClientRect: () => rect(seen), classList: { contains: (name) => name === 'sized' && glides > 0 } };
  const context = {
    map: { getContainer: () => ({ querySelectorAll: () => groups }) }, window: { innerWidth: width }, state: { board }, turnable: true, NORTH_ROOM_PX: 50,
    panel: { hidden: !details, getBoundingClientRect: () => rect(details ?? [0, 0, 0, 0]) }, $: () => controls, controls, cardHigh: glides,
    narrowScreen: { matches: screen === 'narrow' }, lowScreen: { matches: screen === 'low' }, rightToLeft: () => rtl, notch: () => notch, coverCredits() {}, facingHint: { hidden: true },
    northGroup: groups[names.indexOf('north')] ?? {}, fullscreenButton: { parentNode: groups[names.indexOf('full')] ?? null },
  };
  vm.runInNewContext(`${part('function clearMapButtons(', '/**\n * The credits of the map where')}\nclearMapButtons();`, context);
  seen = card;
  context.clearMapButtons();
  return Object.fromEntries(names.map((name, i) => {
    const { left, top } = groups[i].getBoundingClientRect();
    return [name, groups[i].style.visibility === 'hidden' ? null : [left, top]];
  }));
}

test('the map\'s buttons stand clear of both cards on a phone held sideways, or are hidden whole (#424)', () => {
  // left to right beside the details and below the header card, folded there
  const phone = { size: [740, 360], card: [12, 12, 372, 71], details: [388, 12, 728, 324] };
  assert.deepEqual(buttonsPlaced({ ...phone, north: false }), { full: [338, 130], locate: [338, 180], zoom: [338, 230] });
  // the one to north, with no room on top of them, beside the uppermost, towards the middle of the map; the others stay
  assert.deepEqual(buttonsPlaced(phone), { north: [288, 130], full: [338, 130], locate: [338, 180], zoom: [338, 230] });
  // right to left in their corner, not under the details across the map
  const mirrored = { ...phone, card: [368, 12, 728, 71], details: [12, 12, 352, 324], rtl: true };
  assert.deepEqual(buttonsPlaced(mirrored), { north: [640, 130], full: [690, 130], locate: [690, 180], zoom: [690, 230] });
  // lower still, the one for the full screen goes aside too, at the same place with the one to north and without
  const low = { ...mirrored, size: [800, 300], card: [428, 12, 788, 71] };
  assert.deepEqual(buttonsPlaced(low), { north: [700, 170], full: [700, 120], locate: [750, 120], zoom: [750, 170] });
  assert.deepEqual(buttonsPlaced({ ...low, north: false }), { full: [700, 120], locate: [750, 120], zoom: [750, 170] });
  // between two notches as far from the details as from the edge of the map
  const iphone = { size: [844, 390], card: [59, 12, 419, 71], details: [445, 12, 785, 333], notch: 47, foot: 71, full: false };
  assert.deepEqual(buttonsPlaced(iphone), { north: [395, 139], locate: [395, 189], zoom: [395, 239] });
  // below a card that the visitor unfolds, and a folded one with a warning, all of them go aside that have no room, in as
  // many columns as it takes: the one for the visitor's position next to the zoom, at its foot, clear of the card's grip
  const unfolded = { north: [188, 270], full: [238, 270], locate: [288, 270], zoom: [338, 230] };
  assert.deepEqual(buttonsPlaced({ ...phone, card: [12, 12, 372, 209] }), unfolded);
  assert.deepEqual(buttonsPlaced({ ...iphone, size: [844, 340], card: [59, 12, 419, 130] }), { north: [295, 229], locate: [345, 229], zoom: [395, 189] });
  // … from the start of its glide to the end of the way back, for a finger to find them where they were
  assert.deepEqual(buttonsPlaced({ ...phone, glides: 197 }), unfolded);
  // where there is no room for the zoom either, they are hidden, never a part of one to be seen, until there is some again
  assert.deepEqual(buttonsPlaced({ ...iphone, size: [844, 340], card: [59, 12, 419, 209] }), { north: null, locate: null, zoom: null });
  assert.deepEqual(buttonsPlaced({ ...iphone, size: [844, 340], before: [59, 12, 419, 209] }), { north: [395, 89], locate: [395, 139], zoom: [395, 189] });
  // not at the very edge of a window lower than all of them, but aside, level with one of them that is below the card
  assert.deepEqual(buttonsPlaced({ size: [800, 280], card: [12, 12, 372, 71], details: [448, 12, 788, 244] }), { north: [348, 100], full: [398, 50], locate: [398, 100], zoom: [398, 150] });
  // a board has the map beside it, not under it: they stay in the corner of that
  assert.deepEqual(buttonsPlaced({ ...phone, size: [370, 360], card: [12, 12, 358, 199], details: [370, 0, 740, 360], board: 50 }), { north: [320, 80], full: [320, 130], locate: [320, 180], zoom: [320, 230] });
  // … and where the card ends beside them, as on a larger phone, they stay as they are
  assert.deepEqual(buttonsPlaced({ size: [844, 390], card: [12, 12, 372, 209], details: [492, 12, 832, 354] }), { north: [442, 110], full: [442, 160], locate: [442, 210], zoom: [442, 260] });
  // with the details closed right to left beside the header card, 10 px from it also with a notch
  assert.deepEqual(buttonsPlaced({ ...iphone, card: [425, 12, 785, 209], details: null, rtl: true }), { north: [375, 139], locate: [375, 189], zoom: [375, 239] });
  // an upright phone and a wide screen as before: above the sheet, and beside the details
  assert.deepEqual(buttonsPlaced({ size: [390, 844], card: [8, 8, 382, 55], details: [0, 439, 390, 844], screen: 'narrow' }), { north: [340, 199], full: [340, 249], locate: [340, 299], zoom: [340, 349] });
  assert.deepEqual(buttonsPlaced({ size: [1280, 800], card: [12, 12, 432, 252], details: [878, 12, 1268, 764], screen: 'wide' }), { north: [828, 520], full: [828, 570], locate: [828, 620], zoom: [828, 670] });
  // (where they move, the line beside the one for the visitor's position moves with them)
  assert.match(read('app.js'), /const placed = \(\) => \{\s*coverCredits\(\);\s*if \(!facingHint\.hidden\) placeHint\(\);\s*\};/);
});

test('the header card folds beside open details on a phone held sideways, as it does on one held upright (#424)', () => {
  const classes = new Set();
  const context = {
    panel: { hidden: false }, state: { display: false }, document: { documentElement: { dataset: {} }, activeElement: null },
    searchBox: { contains: (node) => node === 'field' }, $: () => ({ setAttribute() {}, classList: classes }),
  };
  for (const name of ['narrowScreen', 'lowScreen']) context[name] = { matches: false, addEventListener: (type, listener) => { context[name].turned = listener; } };
  const api = vm.runInNewContext(`${part('const card = { folded: false', '// (also as the page comes')}
    ${part('for (const screen of [narrowScreen, lowScreen]) {', '// The grip works as that of the details')}({ card, showFold, setFold })`, context);
  const folded = () => {
    api.showFold();
    return context.document.documentElement.dataset.fold !== undefined;
  };
  // on a wide screen only by hand
  assert.equal(folded(), false);
  context.lowScreen.matches = true;
  assert.equal(folded(), true);
  context.lowScreen.matches = false;
  context.narrowScreen.matches = true;
  assert.equal(folded(), true);
  // unfolded over open details it is as it was once they close
  context.narrowScreen.matches = false;
  context.lowScreen.matches = true;
  api.setFold(false);
  assert.equal(folded(), false);
  api.card.unfolded = false;
  assert.equal(folded(), true);
  context.panel.hidden = true;
  assert.equal(folded(), false);
  assert.equal(classes.size, 0);
  // not on a display, whose card has no grip to unfold it
  context.panel.hidden = false;
  context.state.display = true;
  assert.equal(folded(), false);
  context.state.display = false;
  // as the phone is turned it folds at once; the search shuts where the visitor folds the card over it, and stays open
  // where the window alone did that, as with the keyboard of a tablet
  context.document.activeElement = 'field';
  assert.equal(folded(), true);
  assert.equal(classes.size, 0);
  context.lowScreen.matches = false;
  context.lowScreen.turned();
  assert.equal(context.document.documentElement.dataset.fold, undefined);
  context.lowScreen.matches = true;
  context.lowScreen.turned();
  assert.equal(context.document.documentElement.dataset.fold, '');
  assert.deepEqual([...classes], ['searching']);
  // back from a board the card is folded, and the search is behind the lens only where the card is
  const app = read('app.js');
  assert.match(app, /card\.unfolded = false;\s*showFold\(\);\s*root\.dataset\.board = /);
  assert.match(app, /const searchBehindLens = \(\) => \(state\.board !== null \? narrowScreen\.matches : document\.documentElement\.dataset\.fold !== undefined\);/);
  // a screen of the same size in the script and in the style sheet, where the two cards never lie on each other
  const low = '(pointer: coarse) and (max-height: 500px) and (min-width: 721px)';
  assert.ok(app.includes(`const lowScreen = matchMedia('${low}');`));
  const css = read('style.css');
  for (const [from, wide] of [[721, 340], [900, 390]]) {
    assert.ok(css.includes(`@media ${low.replace('721', from)} {\n  .controls { max-width: calc(100vw - var(--safe-left) - var(--safe-right) - 3 * var(--gap) - ${wide}px); }\n}`), `${from}`);
    assert.match(css, from === 721 ? /\.panel \{[^}]*\swidth: 340px;/ : /@media \(min-width: 900px\) \{\s*\.panel \{ width: 390px; \}/);
  }
  // at rest after a glide the map's buttons are placed once more: the card has its last size before that; while it glides
  // they stand as below the unfolded card, whose height is measured as the glide or a pull begins
  assert.match(app, /const high = controls\.offsetHeight;\s*cardHigh = high;/);
  assert.match(app, /const open = cardGivesWay\(\);\s*const done = /);
  assert.match(app, /if \(cardGivesWay\(\) === open\) setFold\(fold\);\s*else showFold\(\);[\s\S]{0,80}?clearMapButtons\(\);\s*placeBubbles\(\);/);
});

/**
 * Places a bubble with the code of app.js among boxes as the page has them on
 * a screen, each as [left, top, right, bottom], and says where it goes.
 * @param full the size of the bubble in one line; narrower it wraps, and grows by what it wraps
 * @param row its size in one row, for the offer of a language
 */
function bubblePlaced({ size: [width, height], card, details = null, buttons, rtl = false, narrow = false, low = false, full = [328, 94], row = null, tells = false, notch = 0, credits = null }) {
  const rect = ([left, top, right, bottom]) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
  const classes = new Set();
  const bubble = {
    style: {},
    classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) },
    getBoundingClientRect() {
      const [wide, high] = classes.has('one-row') ? row : full;
      const room = parseFloat(this.style.maxWidth) || width - 32;
      const [w, h] = wide <= room ? [wide, high] : [room, high + 59];
      const middle = parseFloat(this.style.left) || width / 2;
      const foot = height - (parseFloat(this.style.bottom) || 40);
      return rect([middle - w / 2, foot - h, middle + w / 2, foot]);
    },
  };
  const context = {
    map: { getContainer: () => ({ querySelector: () => credits && { getBoundingClientRect: () => rect(credits) }, querySelectorAll: () => buttons.map((box) => ({ style: {}, getBoundingClientRect: () => rect(box) })) }) },
    panel: { hidden: !details, classList: { contains: () => true }, getBoundingClientRect: () => rect(details ?? [0, 0, 0, 0]) },
    $: () => ({ getBoundingClientRect: () => rect(card) }), lowScreen: { matches: low }, document: {}, getComputedStyle: () => ({ bottom: '40px', getPropertyValue: () => `${notch}px` }),
    state: { board: null }, viewSize: { x: width, y: height }, narrowScreen: { matches: narrow }, rightToLeft: () => rtl, SHEET_MIDDLE: 0.48,
    bubble, offer: row ? bubble : {}, offerTells: tells, mapNoteNode: { hidden: true },
  };
  vm.runInNewContext(`${part('function placeBubble(', '// The map without a connection: its vehicles leave it')}\nplaceBubble(bubble);`, context);
  if (bubble.style.visibility === 'hidden') return 'waits';
  const { left, top, right, bottom } = bubble.getBoundingClientRect();
  return { left, top, right, bottom, oneRow: classes.has('one-row') };
}

test('a bubble goes where it covers neither the map\'s buttons nor the header card nor the details, else it waits', () => {
  const at = (left, top, right, bottom, oneRow = false) => ({ left, top, right, bottom, oneRow });
  const row = [254, 52];
  // a phone held sideways, with the details of a stop open: left to right beside the buttons, as on a wide screen
  const phone = { size: [844, 390], card: [12, 12, 372, 209], details: [492, 12, 832, 354], buttons: [[442, 160, 482, 340]], row };
  assert.deepEqual(bubblePlaced(phone), at(60, 256, 388, 350));
  const wide = { size: [1280, 800], card: [12, 12, 432, 252], details: [878, 12, 1268, 764], buttons: [[828, 590, 868, 770]], row };
  assert.deepEqual(bubblePlaced(wide), at(253, 666, 581, 760));
  assert.deepEqual(bubblePlaced({ ...wide, details: null, buttons: [[1230, 590, 1270, 770]] }), at(476, 666, 804, 760));
  // right to left the buttons stand between the cards: on their other side, below the header card (#422), not in the 44 px
  // that are left beside the details
  const mirrored = { size: [844, 390], card: [472, 12, 832, 209], details: [12, 12, 352, 354], buttons: [[422, 180, 462, 360]], rtl: true, row };
  assert.deepEqual(bubblePlaced(mirrored), at(486, 256, 814, 350));
  // and with the details closed not in the middle of the map, where those buttons are
  assert.deepEqual(bubblePlaced({ ...mirrored, details: null }), at(50, 256, 378, 350));
  // clear of the notch of a phone held sideways, and above credits of two lines
  assert.deepEqual(bubblePlaced({ ...mirrored, size: [844, 340], details: null, card: [425, 12, 785, 209], buttons: [[375, 130, 415, 310]], notch: 47, full: [300, 94] }), at(64, 206, 364, 300));
  assert.deepEqual(bubblePlaced({ ...phone, credits: [0, 341, 844, 390] }), at(60, 241, 388, 335));
  // on a wide screen as left to right, beside the details on the other side
  assert.deepEqual(bubblePlaced({ size: [1280, 800], card: [848, 12, 1268, 252], details: [12, 12, 402, 764], buttons: [[1230, 590, 1270, 770]], rtl: true, row }), at(655, 666, 983, 760));
  // the offer of a language in one row where it has no room in full: too narrow a room, or too low a one
  const small = { size: [740, 360], card: [12, 12, 372, 209], details: [388, 12, 728, 324], buttons: [[338, 230, 378, 310]], row };
  assert.deepEqual(bubblePlaced(small), at(45, 268, 299, 320, true));
  assert.deepEqual(bubblePlaced({ ...phone, size: [844, 340] }), at(97, 248, 351, 300, true));
  // … and there at once beside the details on a phone held sideways, whose map is small (#424), not with them closed
  assert.deepEqual(bubblePlaced({ ...phone, low: true }), at(97, 298, 351, 350, true));
  assert.deepEqual(bubblePlaced({ ...phone, low: true, details: null, buttons: [[794, 160, 834, 340]] }), at(258, 256, 586, 350));
  // what the way back answers is said in full, whatever it covers
  assert.deepEqual(bubblePlaced({ ...small, tells: true }), at(16, 167, 328, 320));
  // lower still it waits, and has room beside the header card once the details are closed; another bubble has no second form
  const low = { ...phone, size: [800, 300], details: [448, 12, 788, 264], buttons: [[398, 120, 438, 250]] };
  assert.equal(bubblePlaced(low), 'waits');
  assert.deepEqual(bubblePlaced({ ...low, details: null, buttons: [[750, 70, 790, 250]] }), at(397, 166, 725, 260));
  assert.equal(bubblePlaced({ ...small, row: null }), 'waits');
  // upright above the sheet, and not over the header card where the sheet stands high
  const upright = { size: [390, 844], card: [8, 8, 382, 55], details: [0, 439, 390, 844], buttons: [[340, 249, 380, 429]], narrow: true, row };
  assert.deepEqual(bubblePlaced(upright), at(16, 276, 330, 429));
  assert.deepEqual(bubblePlaced({ ...upright, details: [0, 160, 390, 844], buttons: [] }), at(68, 98, 322, 150, true));
  assert.equal(bubblePlaced({ ...upright, details: [0, 120, 390, 844], buttons: [] }), 'waits');
  // while it waits a tap elsewhere does not put it away, as the one that closes the details gives it room
  const app = read('app.js');
  assert.match(app, /document\.addEventListener\('pointerdown', \(event\) => offer\.hidden \|\| offerWaits\(\) \|\| offer\.contains\(event\.target\) \|\| hideOffer\(\), true\);/);
  assert.match(app, /if \(offer\.hidden \|\| \(waited && state\.board !== null\)\) return;/);
  assert.equal(app.match(/clearMapButtons\(\);\s*placeBubbles\(\);\s*cardsMove\(\);/g).length, 2);
});

/**
 * Runs the part of app.js that turns the map, with a map that notes what it
 * is told and stands where it is put: its places are its pixels.
 */
function turnedMap({ state = {}, styleUrl = true, fixed = false } = {}) {
  const heard = {}, timers = [];
  const page = { bearing: 0, zooming: false, now: 0, eased: [], held: new Set() };
  const on = (type, listener) => { (heard[type] ??= []).push(listener); };
  const handler = { enable() {}, disable() {}, enableRotation() {}, disableRotation() {} };
  const map = {
    on, once: on, dragRotate: handler, touchZoomRotate: handler, isZooming: () => page.zooming, getBearing: () => page.bearing, setBearing: (to) => page.turn(to),
    easeTo: (options) => page.eased.push(options), project: ([x, y]) => ({ x, y }), unproject: ([x, y]) => [x, y], getCanvas: () => ({ focus() {} }), getCanvasContainer: () => ({}),
  };
  const context = {
    map, FIXED: fixed, document: { activeElement: null }, window: { addEventListener() {} }, performance: { now: () => page.now }, t: (key) => key, $: () => ({}),
    state: { board: null, selection: null, follow: false, position: null, vehicles: new Map(), ...state }, viewSize: { x: 400, y: 800 }, sightHeld: page.held,
    freeMap: () => ({ padding: { left: 0, top: 100, right: 0, bottom: 400 } }), chosenIn: ({ at, room }) => at.x >= room.left && at.x <= room.right && at.y >= room.top && at.y <= room.bottom,
    el: (tag, props) => ({ ...props, style: {} }), toDom: () => ({ style: {} }), setTimeout: (run) => timers.push(run), clearTimeout: (id) => { if (id) timers[id - 1] = () => {}; },
    keysOnMap: () => true, cross: { point: { x: 200, y: 300 }, step: null }, ownOffset: () => [0, 0],
    // (it does not turn with the visitor here: see facingMap)
    facing: { on: false }, endFacing() {}, showLocating() {},
  };
  const source = [
    ...constants(['NORTH_SNAP_DEG', 'NORTH_STAYS_MS', 'TURN_KEY_DEG', 'TURN_MS']),
    part('function turnKey(event) {', '\nmap.getCanvas()'), part('// ---------- which way is up ----------', '// ---------- the pointer to what is open'),
    '({ mayTurn, needle, northGroup, northButton, turnKey })',
  ].join('\n');
  const parts = vm.runInNewContext(source, context);
  const tell = (type, event = {}) => (heard[type] ?? []).forEach((listener) => listener(event));
  Object.assign(page, parts, {
    turn(to) { page.bearing = to; tell('rotate'); },
    // a hand lets go of the map
    letGo: () => tell('moveend', { originalEvent: {} }),
    tell,
    wait: () => timers.splice(0).forEach((run) => run()),
    key: (key, props = {}) => page.turnKey({ key, shiftKey: true, preventDefault() {}, stopPropagation() {}, ...props }),
  });
  page.mayTurn(styleUrl);
  tell('style.load');
  return page;
}

test('the needle points to the north while the map is turned, and a press on it turns the map back around what is looked at', () => {
  const page = turnedMap();
  assert.equal(page.northGroup.hidden, true);
  page.turn(40);
  assert.equal(page.northGroup.hidden, false);
  assert.equal(page.needle.style.transform, 'rotate(-40deg)');
  page.northButton.onclick();
  // around the middle of the map the cards leave free
  assert.deepEqual({ bearing: page.eased[0].bearing, around: [...page.eased[0].around] }, { bearing: 0, around: [200, 250] });
  // the button is still there for the second press of a double tap, which turns nothing
  page.turn(0);
  assert.equal(page.northGroup.hidden, false);
  page.northButton.onclick();
  assert.equal(page.eased.length, 1);
  page.wait();
  assert.equal(page.northGroup.hidden, true);
  // around an open stop or the vehicle of an open trip on the free map, not under the details
  const pivot = (state) => {
    const one = turnedMap({ state });
    one.turn(-90);
    one.northButton.onclick();
    return [...(one.eased[0].around ?? one.eased[0].center)];
  };
  assert.deepEqual(pivot({ selection: { type: 'station', data: { lon: 50, lat: 300 } } }), [50, 300]);
  assert.deepEqual(pivot({ selection: { type: 'station', data: { lon: 50, lat: 500 } } }), [200, 250]);
  assert.deepEqual(pivot({ selection: { type: 'trip', id: 'a' }, vehicles: new Map([['a', { lon: 70, lat: 200 }]]) }), [70, 200]);
  // … or the visitor's own position, which the map follows
  assert.deepEqual(pivot({ follow: true, position: { lon: 60, lat: 260 }, selection: { type: 'station', data: { lon: 50, lat: 300 } } }), [60, 260]);
  // pressed on a flight, it waits until the map is there
  const flying = turnedMap();
  flying.turn(90);
  flying.zooming = true;
  flying.northButton.onclick();
  assert.equal(flying.eased.length, 0);
  flying.tell('moveend');
  assert.equal(flying.eased[0].bearing, 0);
  // … and leaves the map to a hand that takes it on the way
  const taken = turnedMap();
  taken.turn(90);
  taken.zooming = true;
  taken.northButton.onclick();
  taken.held.add(1);
  taken.tell('moveend');
  assert.equal(taken.eased.length, 0);
});

test('let go close to north the map goes there, and Shift with an arrow key turns it around the crosshair', () => {
  const page = turnedMap();
  for (const [bearing, goes] of [[9, true], [-9, true], [11, false], [-11, false], [0, false]]) {
    page.eased.length = 0;
    page.turn(bearing);
    page.letGo();
    assert.equal(page.eased.length === 1 && page.eased[0].bearing === 0, goes, String(bearing));
  }
  // from one multiple of 15 to the next; quick presses add up, a key held down does not run ahead of the map
  page.turn(0);
  const goals = () => page.eased.map(({ bearing }) => bearing);
  assert.equal(page.key('ArrowRight'), true);
  page.key('ArrowRight');
  page.key('ArrowRight', { repeat: true });
  assert.deepEqual(goals(), [15, 30]);
  assert.deepEqual([...page.eased[0].around], [200, 300]);
  page.now = 1000;
  page.turn(38);
  page.key('ArrowLeft');
  assert.deepEqual(goals(), [15, 30, 30]);
  assert.equal(page.key('ArrowUp'), false);
  assert.equal(page.key('ArrowLeft', { shiftKey: false }), false);
  // a map of picture tiles and a screen on a wall stay as they are
  assert.equal(turnedMap({ styleUrl: false }).key('ArrowLeft'), false);
  assert.equal(turnedMap({ fixed: true }).key('ArrowLeft'), false);
});

/**
 * Runs the parts of app.js that show where the visitor is and turn the map
 * with them, with a phone that points where it is told to and a map that is
 * drawn when it is told to.
 * @param iphone   whether the way comes as on an iPhone: asked for with a press, and as one figure
 * @param answer   what its owner says to that question
 * @param compass  whether the device tells the way at all
 * @param drawn    whether the map is one that can be turned
 */
function facingMap({ iphone = false, answer = 'granted', compass = true, drawn = true } = {}) {
  const heard = {}, sensors = {}, timers = [];
  const page = { bearing: 0, centre: [10, 50], moving: false, now: 0, held: new Set(), angle: 0, notes: [], asked: 0, off: 0, eased: [], passed: [], ends: 0, draws: 0, buttons: [], panel: { hidden: true, classList: { contains: () => false } } };
  const tell = (type, event = {}) => (heard[type] ?? []).forEach((listener) => listener(event));
  const handler = { enable() {}, disable() {}, enableRotation() {}, disableRotation() {} };
  // (a degree is a thousand pixels, also while the map is turned)
  const go = ({ bearing = page.bearing, center = page.centre, offset = [0, 0] }) => {
    page.centre = center.map((at, axis) => at - offset[axis] / 1000);
    page.bearing = ((bearing + 540) % 360) - 180;
    page.passed = [...page.passed, Math.round(page.bearing)];
    tell('rotate');
  };
  const map = {
    on: (type, listener) => { (heard[type] ??= []).push(listener); }, once() {}, dragRotate: handler, touchZoomRotate: handler, isZooming: () => false, isRotating: () => false, isMoving: () => page.moving,
    getBearing: () => page.bearing, setBearing: (bearing) => go({ bearing }), getZoom: () => 15, getCenter: () => ({ lng: page.centre[0], lat: page.centre[1] }),
    project: (place) => ({ x: ((place.lng ?? place[0]) - page.centre[0]) * 1000 + 195, y: ((place.lat ?? place[1]) - page.centre[1]) * 1000 + 422 }),
    unproject: ([x, y]) => ({ lng: page.centre[0] + (x - 195) / 1000, lat: page.centre[1] + (y - 422) / 1000 }), getCanvas: () => ({ focus() {} }), getCanvasContainer: () => ({}),
    flyTo: go,
    easeTo(options) {
      page.eased.push(options);
      go(options);
      page.moving = options.easeId === 'facing';
    },
    stop() {
      if (!page.moving) return;
      page.moving = false;
      page.ends += 1;
      tell('moveend');
    },
    getContainer: () => ({ getBoundingClientRect: () => ({ left: 0, top: 0, right: 390, bottom: 844 }), querySelectorAll: () => page.buttons.map((box) => ({ style: {}, getBoundingClientRect: () => box })), querySelector: () => page.credits && { getBoundingClientRect: () => page.credits } }),
  };
  const node = (props = {}) => {
    const classes = new Set();
    // (the line beside the button, 150 px wide, is where its style says)
    const box = props.class !== 'facing-hint' ? () => ({ left: 340, right: 380, top: 600, bottom: 640, width: 40 })
      : function () { const [right, top] = [380 - parseFloat(this.style.right), 600 + parseFloat(this.style.top) - 18]; return { left: right - 150, right, top, bottom: top + 36 }; };
    return { attrs: {}, style: {}, offsetHeight: 36, ...props, append() {}, setAttribute(name, value) { this.attrs[name] = value; }, getBoundingClientRect: box, classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)), list: () => [...classes].join(' ') } };
  };
  const window = { addEventListener: (type, listener) => { sensors[type] = listener; }, removeEventListener: (type) => { delete sensors[type]; } };
  if (compass && !iphone) window.ondeviceorientationabsolute = null;
  const context = {
    map, window, FIXED: false, keepMap() {}, document: { activeElement: null }, performance: { now: () => page.now }, t: (key) => key, $: () => ({}), screen: { orientation: { get angle() { return page.angle; } } },
    // (Chromium has the question as well, and the event that says it need not be asked)
    DeviceOrientationEvent: compass ? { requestPermission: async () => { page.asked += 1; await page.late; return answer; } } : undefined,
    navigator: { geolocation: { watchPosition: (found, failed) => { Object.assign(page, { found, refuse: () => failed({ code: 1, PERMISSION_DENIED: 1 }), loses: () => failed({ code: 2, PERMISSION_DENIED: 1 }) }); return 1; }, clearWatch() { page.off += 1; } } },
    state: { board: null, selection: null, follow: false, position: null, vehicles: new Map(), stations: [], outline: [], bbox: [0, 0, 90, 90] }, sight: null, viewSize: { x: 390, y: 844 }, metresPerPixel: () => 1, sightHeld: page.held,
    // (a phone, whose free map ends at the top of the details where some are open)
    narrowScreen: (page.narrow = { matches: true }), panel: page.panel, controls: { getBoundingClientRect: () => page.card ?? { left: 12, right: 378, top: 12, bottom: 56 } }, notch: (side) => page.notch?.[side] ?? 0, freeMap: () => ({ padding: { left: 24, top: page.free ? 2 * page.free - 820 : 80, right: 24, bottom: page.panel.hidden ? 24 : 430 }, fits: true }), chosenIn: () => true, keysOnMap: () => true, cross: { point: null, step: null },
    el: (tag, props) => node(props), icon: () => node(), toDom: () => node(), mdiCrosshairs: '', mdiNavigation: '', clearMapButtons() { if (page.facingHint?.hidden === false) context.placeHint(); }, rightToLeft: () => Boolean(page.mirrored), draw() {}, askDraw() { page.draws += 1; }, showNote: (text) => page.notes.push(text), placeMoved() {}, placeRefused: (text) => { page.refused = page.asking ? text : null; return Boolean(page.asking); },
    setTimeout: (run) => timers.push(run), clearTimeout() {},
  };
  const source = [
    ...constants(['LOCATE_ZOOM', 'LOCATE_TIMEOUT_MS', 'NORTH_SNAP_DEG', 'NORTH_STAYS_MS', 'COMPASS_SETTLE_S', 'CARDS_REST_MS', 'FACING_CONE_PX', 'OWN_ROOM_PX', 'DRIVEN_MPS', 'DRIVEN_HOLD_MS', 'WALKED_MPS', 'WALKED_READINGS', 'FACING_LAG_S', 'DRIVEN_LAG_S', 'FACING_WAKE_DEG', 'FACING_STILL_MS', 'FACING_BREAK_MS', 'FACING_HINT_MS']),
    part("// ---------- the visitor's own position ----------", '// ---------- the chosen vehicle in sight'), part('// ---------- which way is up ----------', '// ---------- the pointer to what is open'),
    '({ mayTurn, facing, compassWay, centreAfresh, locateButton, facingHint, northGroup, northButton, startLocating })',
  ].join('\n');
  Object.assign(page, vm.runInNewContext(source, context), {
    state: context.state, project: map.project, tell, press: () => page.locateButton.onclick(),
    // the phone points somewhere, lying in the hand, for so many seconds; the map is drawn 60 times in each
    points(way, seconds = 2) {
      const event = iphone ? { webkitCompassHeading: way, webkitCompassAccuracy: 10 } : { absolute: true, alpha: (360 - way) % 360, beta: 0, gamma: 0 };
      for (let frame = 0; frame < seconds * 60; frame += 1) {
        page.now += 1000 / 60;
        sensors[iphone ? 'deviceorientation' : 'deviceorientationabsolute']?.(event);
        tell('render');
      }
    },
    // a position has come, with the speed and the course of the visitor where the device tells them
    moves: (longitude, latitude, speed = null, heading = null) => page.found({ coords: { latitude, longitude, accuracy: 10, speed, heading } }),
    looks: () => page.locateButton.classList.list(), listens: () => Object.keys(sensors).some((type) => type.startsWith('deviceorientation')),
  });
  tell('style.load');
  page.mayTurn(drawn);
  return page;
}
// (it rests as soon as nobody could tell the difference)
const answered = async () => { for (let i = 0; i < 5; i += 1) await null; };
const near = (got, wanted, message) => assert.ok(Math.abs(got - wanted) < 1, (message ?? '') + ' ' + got + ' is not ' + wanted);

// #418: the map turns with the visitor
test('the button for the visitor\'s position shows it, then has the map turn with them, then north up again', () => {
  const page = facingMap();
  page.press();
  assert.equal(page.looks(), 'follows waiting');
  page.moves(11, 49);
  page.points(90);
  assert.deepEqual([page.bearing, page.looks(), page.locateButton.title, page.locateButton.attrs['aria-pressed']], [0, 'follows here', 'map.facing', 'false']);
  page.press();
  page.points(90);
  near(page.bearing, 90);
  assert.deepEqual([page.looks(), page.locateButton.attrs['aria-label'], page.locateButton.attrs['aria-pressed'], page.facingHint.hidden, page.northGroup.hidden], ['follows here turns', 'map.facing', 'true', false, false]);
  // the shorter way round, over north; the button to north stays there although north is up now
  page.passed = [];
  page.points(350);
  near(page.bearing, -10);
  assert.ok(page.passed.includes(0) && !page.passed.some((way) => Math.abs(way) > 95), page.passed.join(' '));
  page.points(0);
  assert.equal(page.northGroup.hidden, false);
  page.points(200);
  page.press();
  page.points(200);
  assert.deepEqual([page.bearing, page.looks(), page.state.follow, page.facingHint.hidden], [0, 'follows here', true, true]);
  // … as the needle does it
  page.press();
  page.points(200);
  page.northButton.onclick();
  page.points(200);
  assert.deepEqual([page.bearing, page.looks()], [0, 'follows here']);
  assert.equal(page.off, 0);
});

// "To this stop" with "My location" (#430): the list is what the visitor is to see, not the map on the move
test('the position shown for a list of connections leaves the map where it is, until the button is pressed', () => {
  const page = facingMap();
  page.startLocating();
  page.moves(11, 49);
  assert.deepEqual([page.state.position.lon, page.state.follow, page.centre, page.locateButton.attrs['aria-pressed']], [11, false, [10, 50], 'false']);
  page.moves(11.001, 49);
  assert.deepEqual(page.centre, [10, 50]);
  // (the press then goes there as the first one does, in to where one sees the streets)
  page.press();
  assert.deepEqual([page.state.follow, page.locateButton.attrs['aria-pressed'], page.eased.length], [true, 'true', 0]);
  near(page.centre[0], 11.001);
});

test('that the position cannot be had is said where it was asked for: in the question, else in the note of the map', () => {
  for (const [asking, notes, refused] of [[true, [], 'locate.denied'], [false, ['locate.denied'], null]]) {
    const page = facingMap();
    page.asking = asking;
    page.startLocating();
    page.refuse();
    assert.deepEqual([page.notes, page.refused, page.state.position, page.off], [notes, refused, null, 1]);
  }
  const page = facingMap();
  page.asking = true;
  page.startLocating();
  page.moves(120, 49);
  assert.deepEqual([page.notes, page.refused, page.state.position], [[], 'locate.outside', null]);
});

test('a hand that moves or turns the map ends that it turns with the visitor, and one that only holds it does not', () => {
  const page = facingMap();
  const turning = () => {
    if (!page.state.follow) page.press();
    page.press();
    page.points(90);
    assert.equal(page.facing.on, true);
  };
  page.press();
  page.moves(11, 49);
  page.points(90);
  turning();
  // (a finger comes down as the map turns: left where it is, without MapLibre's stop(), which would end what the finger begins)
  page.points(180, 0.2);
  const [there, ends] = [page.bearing, page.ends];
  page.held.add(1);
  page.points(180);
  assert.deepEqual([page.bearing, page.ends, there > 90 && there < 170], [there, ends, true]);
  page.held.clear();
  page.moving = false;
  page.points(180);
  near(page.bearing, 180, 'let go');
  page.tell('rotatestart', { originalEvent: {} });
  assert.deepEqual([page.facing.on, page.state.follow], [false, true]);
  turning();
  page.tell('movestart', { originalEvent: {} });
  assert.deepEqual([page.facing.on, page.state.follow, page.locateButton.title, page.locateButton.attrs['aria-pressed']], [false, false, 'map.locate', 'false']);
  // and a map that can no longer be turned, as one of picture tiles
  turning();
  page.mayTurn(false);
  assert.deepEqual([page.facing.on, page.bearing, page.locateButton.title], [false, 0, 'map.locate']);
});

test('where the map cannot turn with the visitor, the button shows their position and hides it again', () => {
  for (const options of [{ compass: false }, { drawn: false }]) {
    const page = facingMap(options);
    page.press();
    page.moves(11, 49);
    page.points(90);
    assert.deepEqual([page.locateButton.title, page.locateButton.attrs['aria-pressed']], ['map.locate', 'true']);
    page.press();
    assert.deepEqual([page.off, page.state.position, page.looks(), page.listens()], [1, null, '', false]);
  }
});

test('an iPhone is asked for the way with the press that wants it, once, and may say no', async () => {
  const page = facingMap({ iphone: true });
  page.press();
  page.moves(11, 49);
  assert.deepEqual([page.asked, page.listens(), page.locateButton.title], [0, false, 'map.facing']);
  page.press();
  await answered();
  assert.deepEqual([page.asked, page.facing.on], [1, false]);
  page.points(45);
  near(page.bearing, 45);
  page.press();
  page.press();
  assert.deepEqual([page.asked, page.facing.on, page.notes.length], [1, true, 0]);
  const refused = facingMap({ iphone: true, answer: 'denied' });
  refused.press();
  refused.moves(11, 49);
  refused.press();
  await answered();
  assert.deepEqual([[...refused.notes], refused.locateButton.title, refused.state.follow], [['locate.noCompass'], 'map.locate', true]);
  // … not on board, where the way is known without it, until the ride ends
  const rider = facingMap({ iphone: true, answer: 'denied' });
  rider.press();
  rider.moves(11, 49, 12, 70);
  rider.press();
  await answered();
  rider.moves(11, 49, 12, 70);
  rider.points(0);
  near(rider.bearing, 70);
  assert.deepEqual([rider.notes.length, rider.facing.on], [0, true]);
  rider.now += 61_000;
  rider.moves(11, 49, 0, null);
  assert.deepEqual([rider.facing.on, rider.facing.way, rider.locateButton.title], [false, null, 'map.locate']);
  // … and with a yes the map turns at once there as well, also while the bus waits
  const waiting = facingMap({ iphone: true });
  waiting.press();
  waiting.moves(11, 49, 12, 70);
  waiting.moves(11, 49, 0, null);
  waiting.press();
  await answered();
  assert.equal(waiting.facing.on, true);
  waiting.points(0);
  near(waiting.bearing, 70);
});

test('an answer that comes late turns nothing on that has ended meanwhile', async () => {
  const asked = async (meanwhile) => {
    const page = facingMap({ iphone: true });
    let answer;
    page.late = new Promise((resolve) => { answer = resolve; });
    page.press();
    page.moves(11, 49);
    page.press();
    meanwhile(page);
    answer();
    await answered();
    page.points(45);
    return page;
  };
  near((await asked(() => {})).bearing, 45);
  const dragged = await asked((page) => page.tell('movestart', { originalEvent: {} }));
  assert.deepEqual([dragged.bearing, dragged.facing.on, dragged.state.follow], [0, false, false]);
  const ended = await asked((page) => page.refuse());
  assert.deepEqual([ended.bearing, ended.listens(), ended.notes.length], [0, false, 1]);
});

test('the way a phone points is that of its upper edge lying flat, and of what is behind it held up, on its side as well', () => {
  const { compassWay } = facingMap();
  const way = (alpha, beta, gamma, angle = 0) => Math.round(compassWay({ absolute: true, alpha, beta, gamma }, angle)) % 360;
  for (const beta of [0, 30, 60, 89, 91, 120, 150]) assert.equal(way(270, beta, 0), 90, 'raised by ' + beta);
  // upright it is held askew as well: leaning to a side by 15 degrees
  const leant = (beta, lean) => {
    // (the angles of a phone raised by so much and then turned in its own plane)
    const [b, l] = [beta, lean].map((degrees) => (degrees * Math.PI) / 180);
    const [right, top, behind] = [[Math.cos(l), Math.sin(l) * Math.cos(b), Math.sin(l) * Math.sin(b)], [-Math.sin(l), Math.cos(l) * Math.cos(b), Math.cos(l) * Math.sin(b)], [0, -Math.sin(b), Math.cos(b)]];
    const [x, z] = [Math.asin(top[2]), Math.atan2(-top[0], top[1])].map((angle) => (angle * 180) / Math.PI);
    return compassWay({ absolute: true, alpha: z, beta: x, gamma: (Math.atan2(-right[2], behind[2]) * 180) / Math.PI }, 0);
  };
  assert.ok(Math.abs(((leant(88, 15) + 540) % 360) - 180) < 2, String(leant(88, 15)));
  // turned on the spot to its left side or its right one: what is right of the phone, or left of it, is up on the screen
  assert.equal(way(270, 0, 0, 90), 180);
  assert.equal(way(270, 0, 0, 270), 0);
  assert.equal(way(0, 0, -89, 90), 90);
  // as an iPhone says it, and what says nothing: an event against no north, one without figures, a compass that is lost
  assert.equal(compassWay({ webkitCompassHeading: 300, webkitCompassAccuracy: 15 }, 90), 30);
  assert.equal(compassWay({ webkitCompassHeading: 300, webkitCompassAccuracy: -1 }, 0), null);
  assert.equal(compassWay({ absolute: false, alpha: 10, beta: 0, gamma: 0 }, 0), null);
  assert.equal(compassWay({ absolute: true, alpha: null, beta: null, gamma: null }, 0), null);
});

test('on board the map turns with the way the vehicle goes, also while that waits, and with the phone again once its rider walks', () => {
  const page = facingMap();
  page.press();
  page.moves(11, 49);
  page.points(200);
  page.press();
  page.moves(11, 49, 12, 90);
  page.points(200, 6);
  near(page.bearing, 90, 'on board');
  // (braking, waiting and setting off, through the speeds of somebody on foot, and a crawl in traffic)
  for (const speed of [3, 2, 1, 0, 0.1, 0, 0.1, 1, 2, 3, 2.4, 2.3, 2.4, 2.4, 1.9, 2.4, 1, 0, 1, 1.5, 0, 1, 0, 1.5, 1, 0]) {
    page.moves(11, 49, speed, speed > 2.5 ? 90 : null);
    page.points(200, 1);
    near(page.bearing, 90, 'at ' + speed + ' m/s');
  }
  // … and one that tells the speed without a course
  for (let i = 0; i < 6; i += 1) page.moves(11, 49, 10, null);
  page.points(200, 30);
  near(page.bearing, 90, 'at a stop');
  for (let i = 0; i < 5; i += 1) page.moves(11, 49, 1.3, 0);
  page.points(200);
  near(page.bearing, -160, 'on foot');
  // … or a minute after it last went as fast
  page.moves(11, 49, 12, 90);
  page.points(200, 59);
  near(page.bearing, 90, 'for a minute');
  page.points(200, 5);
  near(page.bearing, -160, 'and no longer');
  // … but for as long as no position comes, as in a tunnel
  page.moves(11, 49, 12, 90);
  page.points(200, 3);
  page.loses();
  page.points(200, 70);
  near(page.bearing, 90, 'in a tunnel');
  // (the course comes once a second: the map takes longer to turn after it than after the phone)
  const half = (go) => {
    const from = page.bearing;
    go();
    page.points(200, 0.4);
    return Math.abs(page.bearing - from) / 90;
  };
  const onBoard = half(() => page.moves(11, 49, 12, 0));
  assert.ok(onBoard > 0.2 && onBoard < 0.5, String(onBoard));
});

test('the map turns evenly with the visitor, without swinging past them, and rests with them', () => {
  const page = facingMap();
  page.press();
  page.moves(11, 49);
  page.points(0);
  page.press();
  page.points(0);
  page.eased.length = 0;
  page.points(90);
  const ways = page.eased.map(({ bearing }) => bearing);
  const steps = ways.slice(1).map((way, i) => way - ways[i]);
  assert.ok(steps.every((step) => step > -0.001 && step < 8), steps.map((step) => step.toFixed(1)).join(' '));
  // it is there within a second, and moves the map no more then
  assert.ok(ways[60] > 89, String(ways[60]));
  assert.equal(page.moving, false);
  page.eased.length = 0;
  page.points(91);
  assert.equal(page.eased.length, 0);
  // it goes along as well, and one long move of the map is many
  page.moves(11.01, 49);
  page.points(91);
  near(page.project([11.01, 49]).x, 195);
  assert.ok(page.eased.every(({ easeId }) => easeId === 'facing'));
  // … which ends every four seconds for what waits for that, and goes on
  page.ends = 0;
  for (let way = 91; way < 91 + 450; way += 1) page.points(way % 360, 1 / 60);
  assert.equal(page.ends, 1);
  // and behind a board that covers the map it rests
  page.state.board = 100;
  page.points(0);
  page.eased.length = 0;
  page.points(90);
  assert.deepEqual([page.eased.length, page.moving], [0, false]);
  page.state.board = null;
  page.points(90);
  near(page.bearing, 90);
});

test('on a phone the visitor is kept in the middle of the map that the header card and the details leave free', () => {
  const page = facingMap();
  const at = () => {
    const { x, y } = page.project([page.state.position.lon, page.state.position.lat]);
    return [Math.round(x), Math.round(y)];
  };
  page.press();
  page.moves(11, 49);
  assert.deepEqual(at(), [195, 422 + 28]);
  page.panel.hidden = false;
  page.moves(11, 49);
  assert.deepEqual(at(), [195, 422 - 175]);
  // turning with them it glides there and back as the details open and close
  page.points(90);
  page.press();
  page.points(90);
  assert.deepEqual(at(), [195, 247]);
  page.panel.hidden = true;
  page.points(90, 0.1);
  assert.ok(at()[1] > 247 && at()[1] < 450, String(at()));
  page.points(90, 3);
  assert.deepEqual(at(), [195, 450]);
  // following without turning, they go there as soon as the cards rest, and a stop that is open stays in sight with them
  page.press();
  page.panel.hidden = false;
  page.centreAfresh();
  assert.deepEqual(at(), [195, 247]);
  const stop = (by) => {
    page.state.selection = { type: 'station', id: 'a', data: null };
    page.state.stations = [{ id: 'a', lon: 11, lat: 49 + by / 1000 }];
    page.centreAfresh();
    return at()[1];
  };
  // (80 to 414 are free: a stop 200 px above them, one as far below, one that is too far, and one out of sight sideways)
  assert.deepEqual([stop(-200), stop(200), stop(-400), stop(50)], [280, 214, 247, 247]);
  stop(200);
  page.state.stations[0].lon += 0.2;
  page.centreAfresh();
  assert.deepEqual(at(), [195, 247]);
  // once they have walked out of its reach, or from afar into it, they stay in the middle, also as the position trembles
  const walk = (from, ...to) => {
    stop(0);
    page.moves(11, 49 - from / 1000);
    page.state.selection = { ...page.state.selection };
    return to.map((by) => { page.moves(11, 49 - by / 1000); return at()[1]; });
  };
  assert.deepEqual(walk(200, 300, 340, 330, 340, 100), [114, 247, 247, 247, 247]);
  assert.deepEqual(walk(400, 340, 330, 340, 300), [247, 247, 247, 247]);
  // … until the location is switched off and on again
  page.refuse();
  page.press();
  page.moves(11, 48.8);
  assert.deepEqual(at(), [195, 214]);
  // back to north it is where the stop will be then: one below them on the map upside down is above them
  page.moves(11, 49);
  stop(200);
  page.bearing = 180;
  page.northButton.onclick();
  assert.equal(page.bearing, 0);
  near(page.eased.at(-1).offset[1], 280 - 422);
  // … not under a finger: after it
  page.state.selection = null;
  page.centreAfresh();
  page.held.add(1);
  page.panel.hidden = true;
  page.centreAfresh();
  assert.deepEqual(at(), [195, 247]);
  page.held.clear();
  page.tell('moveend');
  assert.deepEqual(at(), [195, 450]);
});

test('the line that says that the map turns stands beside the button, clear of the visitor and of the other buttons', () => {
  const placed = (position, buttons = [], over = {}) => {
    const page = Object.assign(facingMap(), over);
    // (the visitor is kept in the middle between the cards: these as high as it takes)
    page.free = position;
    page.buttons = buttons;
    page.press();
    page.moves(11, 49);
    page.points(90);
    page.press();
    return [380 - parseFloat(page.facingHint.style.right), 600 + parseFloat(page.facingHint.style.top)];
  };
  assert.deepEqual(placed(450), [330, 620]);
  // (their ring and cone from 44 px above them to 30 below)
  assert.deepEqual(placed(600), [330, 648]);
  assert.deepEqual(placed(640), [330, 578]);
  // … to the left of another button there
  assert.deepEqual(placed(640, [{ left: 290, right: 330, top: 550, bottom: 590 }]), [280, 578]);
  // … below the header card where it would go under that, short of the credits, and clear of the visitor there as well
  const card = { left: 12, right: 250, top: 12, bottom: 625 };
  assert.deepEqual(placed(450, [], { card }), [330, 649]);
  assert.deepEqual(placed(450, [], { card, credits: { top: 665 } }), [330, 645]);
  assert.deepEqual(placed(450, [], { card, credits: { top: 655 } }), [330, 643]);
  assert.deepEqual(placed(450, [], { card: { ...card, right: 175 } }), [330, 620]);
  assert.deepEqual(placed(640, [], { card: { ...card, bottom: 607 } }), [330, 688]);
  // … and one beside a button low on the map not over the credits
  assert.deepEqual(placed(450, [], { credits: { top: 630 } }), [330, 612]);
  // as wide as the map on that side: up to its edge, and right to left beside the details of a wide screen up to those (#424)
  const room = ({ mirrored, narrow, board = null, notch }) => {
    const page = Object.assign(facingMap(), { notch });
    page.mirrored = mirrored;
    page.press();
    page.moves(11, 49);
    page.points(90);
    page.panel.hidden = false;
    page.panel.getBoundingClientRect = () => ({ left: 12, right: 150, top: 12, bottom: 354 });
    page.narrow.matches = narrow;
    page.state.board = board;
    page.press();
    return page.facingHint.style.maxWidth;
  };
  assert.equal(room({ mirrored: false, narrow: false }), '314px');
  assert.equal(room({ mirrored: true, narrow: true }), '314px');
  assert.equal(room({ mirrored: false, narrow: false, notch: { left: 47 } }), '267px');
  assert.equal(room({ mirrored: true, narrow: false }), '170px');
  assert.equal(room({ mirrored: true, narrow: false, board: 50 }), '314px');
});

/**
 * The parts of app.js that start connections from where the visitor is, with a
 * page around them that only keeps count: a list from their place (`list`), or
 * the question where from (`asks`), beside a stop at 11.06, 49.45.
 */
function fromWhereOneIs({ later = null, connections = [] } = {}) {
  const north = (metres) => ({ lat: 49.45 + metres / 111_320, lon: 11.06 });
  const page = { now: Date.parse('2026-11-16T13:37:00Z') / 1000, draws: 0, fetched: 0, locates: 0, chosen: null, stops: [], north, answers: [], opened: null, loads: [], ways: null, timers: [] };
  const goal = { name: 'Ziel', ...north(20_000) };
  const context = {
    HOME: null, state: { position: null, change: 3, pace: 5, walk: 10, asking: null, selection: null }, leftOut: () => page.without ?? [], watch: 1, now: () => page.now, metres: metresBetween,
    reachOf: panel.reachOf, estimated: panel.estimated, walksAsked: panel.walksAsked, WALKS: panel.WALKS, VAGUE_M: panel.VAGUE_M, fromPlace: panel.fromPlace, startFrom: panel.startFrom, connectionsShown: panel.connectionsShown, outOfReach: panel.outOfReach, underWay: () => false,
    ofJourney: (selection) => ['journeys', 'connection'].includes(selection?.type), journeysContext: () => ({}), t: (key, { count } = {}) => (count ? `${key} ${count}` : key), icon: () => ({}), mdiCrosshairs: '', formatKm: String,
    goalSearch: { field: { value: '', blur() {} }, listed: [] }, goalKeyboard: false, listResults() {}, sayFound() {}, el: (tag, props) => props,
    stopsNear: async () => page.stops, chooseEnd: (stop) => { page.chosen = stop.name; context.state.asking = null; }, startLocating: () => { page.locates += 1; }, showLocating() {},
    // (as the real one does)
    showSelection: () => { page.draws += 1; context.state.selection.walksShown = page.ownWalks(context.state.selection); }, loadLaterConnections: (byKeyboard, most) => { assert.deepEqual([byKeyboard, most], [false, 1]); page.fetched += 1; },
    setTimeout: (run, ms) => { if (ms > 2000 && ms < 120_000) page.wait = run; else page.timers.push([run, ms]); }, clearTimeout() {}, Date: { now: () => page.now * 1000 }, JSON, Boolean, Object, Math, Number, Promise, console: { warn() {} }, draw() {},
    GONE_S: panel.GONE_S, connectionKey: panel.connectionKey, ridesAsked: panel.ridesAsked, appendConnections: panel.appendConnections, mergeConnections: panel.mergeConnections,
    prependConnections: panel.prependConnections, whenWritten: (when) => (when ? when.kind : null), panelBody: { querySelector: () => null },
    selectionUrl: ({ since, before }) => since ?? -before, askServer: async (since) => ({ ok: true, ...page.said, json: async () => page.answers.shift()?.(since) }), say: (text) => { page.heard = text; }, loadSelection: () => { page.asksAnew = true; }, showFocused() {}, document: {}, focusNext: null,
    select: (type, id, { answer }) => { page.opened = answer.connection; }, sheetName: () => '',
  };
  const source = [
    ...constants(['VAGUE_WAIT_MS', 'AROUND', 'FOOT_WAIT_MS', 'FOOT_AGAIN_MS']),
    // (the script of the footpaths: a stand-in that keeps what is loaded, and says of a stop what the test has, by its metres north)
    part('/**\n * What the question where from lists', '/** While the keyboard of a screen is up'), part('// How far from the stop their connections', '/**\n * Opens a connection of the list'),
    `const list = (() => { ${part('/** What a rider has set for connections', '/** Whether these details are the connections between')} return { askedWithNow, takeConnections, loadLaterConnections, loadEarlierConnections }; })();`,
    part('/**\n * Opens a connection of the list', '/** Opens the trip of a ride'),
    '({ askOwn, startNear, placeMoved, placeRefused, placeOf, fromHere, ownWalks, fillUp, openConnection, ...list, focused: () => focusNext })',
  ].join('\n');
  class WalksFrom {
    constructor({ changed }) { page.come = changed; }

    async load(place, stop, metres) { page.loads.push([Math.round((stop.lat - 49.45) * 111_320), metres]); if (metres === 2500 && page.wider) page.ways = page.wider; }

    to() { return page.ways && (({ lat }, whole = false) => page.ways[`${Math.round((lat - 49.45) * 111_320)}${whole ? ' whole' : ''}`]); }
  }
  context.script = async () => { await page.scriptWaits; if (page.scriptFails) throw new Error('no connection'); return { WalksFrom }; };
  Object.assign(page, vm.runInNewContext(source.replaceAll("import('./footpaths.js')", 'script()'), context), {
    state: context.state,
    // a position comes, so many metres north of the stop
    async at(metres, accuracy = 10) {
      context.state.position = { ...north(metres), accuracy, stale: false };
      page.placeMoved();
      await new Promise((done) => setImmediate(done));
    },
    list(mine = 1) { context.state.selection = { type: 'journeys', mine, start: north(0), goal, filled: 0, data: { from: { id: 'a', name: 'Ab', ...north(0) }, to: goal, connections, later, walk: null } }; },
    asks() { context.state.asking = { end: 'start', other: goal, own: 'offer', wants: false, said: '', around: [] }; },
  });
  return page;
}
const leaving = (hhmm, line = 'U1') => {
  const dep = Date.parse(`2026-11-16T${hhmm}:00Z`) / 1000;
  return { departure: dep, arrival: dep + 600, changes: 0, legs: [{ kind: 'ride', trip: `${line} ${hhmm}`, line, mode: 'subway', from: { station: 'a', name: 'Ab', dep, depDelay: 0, lat: 49.45, lon: 11.06 }, until: { station: 'b', name: 'An', arr: dep + 600, arrDelay: 0 }, change: null }] };
};

test('a list from where the visitor is is drawn anew only where their position changes the minutes they walk, also once they are far from its stop', async () => {
  const page = fromWhereOneIs({ connections: [leaving('14:30')] });
  page.list();
  await page.at(200);
  const { draws } = page;
  // (a step or two)
  for (const metres of [201, 203, 202]) await page.at(metres);
  assert.equal(page.draws, draws);
  await page.at(500);
  assert.equal(page.draws, draws + 1);
  // (gone by train: from now on the connections from that stop, drawn once, and not with every position)
  for (const metres of [3000, 4000, 5000, 6000]) await page.at(metres);
  assert.equal(page.placeOf(page.state.selection), null);
  assert.equal(page.draws, draws + 2);
});

test('from where the visitor is one starts at the stop that is nearest on foot, once the footpaths around them are there (#449)', async () => {
  const page = fromWhereOneIs();
  const stop = (metres) => ({ name: `${metres} m`, metres: Math.abs(metres), ...page.north(metres) });
  page.stops = [-200, 260, 300, 700].map(stop);
  page.ways = { '-200 whole': { metres: 1400 }, '300 whole': { metres: 330 } };
  page.asks();
  page.askOwn(true);
  await page.at(0);
  assert.equal(page.chosen, '300 m');
  // (the footpaths are those around the stop next to them, as far as they walk at the most: 10 minutes at 5 km/h)
  assert.deepEqual(page.loads[0], [-200, 833]);
  const { start, mine, around } = await page.startNear({ name: 'Ziel', ...page.north(20_000) });
  assert.deepEqual([start.name, mine, around.length], ['300 m', 330, 3]);
  // (where even that is further than they want to walk, those further around as well: of a stop at their edge the first ones say
  // only how far it is at the least)
  page.loads.length = 0;
  page.wider = { '-200 whole': { metres: 1400 }, '260 whole': { metres: 2900 }, '300 whole': { metres: 2100 }, '700 whole': { metres: 2600 } };
  page.ways = { ...page.wider, '260 whole': { least: 1100 } };
  const further = await page.startNear({ name: 'Ziel', ...page.north(20_000) });
  assert.deepEqual([further.start.name, further.mine, page.loads], ['-200 m', 1400, [[-200, 833], [260, 2500]]]);
  // (none are needed to say that the place is a rough one, or no stop near)
  page.loads.length = 0;
  page.stops = [stop(3000)];
  assert.equal((await page.startNear({ name: 'Ziel', ...page.north(20_000) })).why, 'far');
  assert.deepEqual(page.loads, []);
  // where they cannot be had, as before
  const without = fromWhereOneIs();
  without.scriptFails = true;
  without.stops = page.stops = [-200, 260].map(stop);
  without.asks();
  without.askOwn(true);
  await without.at(0);
  assert.deepEqual([without.chosen, without.loads], ['-200 m', []]);
});

test('the script of the footpaths holds nothing up: where it is late the footpaths are asked for once it is there, and where it does not come it is asked for again (#449)', async () => {
  const settle = () => new Promise((done) => setImmediate(done));
  const page = fromWhereOneIs({ connections: [leaving('14:30')] });
  page.stops = [{ name: 'Ab', metres: 200, ...page.north(0) }];
  let come;
  page.scriptWaits = new Promise((done) => { come = done; });
  page.state.position = { ...page.north(200), accuracy: 10 };
  const found = page.startNear({ name: 'Ziel', ...page.north(20_000) });
  await settle();
  assert.deepEqual(page.timers.map(([, ms]) => ms), [2000]);
  page.timers.shift()[0]();
  assert.equal((await found).start.name, 'Ab');
  page.list(260);
  await settle();
  assert.deepEqual(page.loads, []);
  come();
  await settle();
  assert.deepEqual(page.loads, [[0, 833]]);
  // it does not come: again after two minutes
  const without = fromWhereOneIs();
  Object.assign(without, { stops: page.stops, scriptFails: true });
  without.state.position = page.state.position;
  await without.startNear({ name: 'Ziel', ...page.north(20_000) });
  without.scriptFails = false;
  await without.startNear({ name: 'Ziel', ...page.north(20_000) });
  assert.deepEqual(without.loads, []);
  without.timers.find(([, ms]) => ms === 120_000)[0]();
  await without.startNear({ name: 'Ziel', ...page.north(20_000) });
  assert.deepEqual(without.loads, [[0, 833]]);
});

test('a list from where the visitor is is drawn anew as the footpaths come, and loads those further around where they walk further than they want (#449)', async () => {
  const far = leaving('14:30');
  Object.assign(far.legs[0].from, { station: 'b', lat: 49.45 + 900 / 111_320 });
  const page = fromWhereOneIs({ connections: [leaving('14:30'), far] });
  page.list(260);
  await page.at(200);
  const { selection } = page.state;
  const minutes = () => page.fromHere(selection).connections.map(({ legs }) => legs[0].minutes);
  assert.deepEqual([minutes(), page.loads[0]], [[4], [0, 833]]);
  const { draws } = page;
  // (there, but they change no minutes: only the map is drawn, along them)
  page.ways = { 0: { metres: 290, path: [1, 2, 3, 4] } };
  page.come();
  assert.deepEqual([page.draws, page.fromHere(selection).connections[0].legs[0].path], [draws, [1, 2, 3, 4]]);
  page.ways = { 0: { metres: 640 } };
  page.come();
  assert.deepEqual([page.draws, minutes()], [draws + 1, [8]]);
  // (the way to the only stop with connections is 20 minutes)
  page.ways = { 0: { metres: 1600 }, 900: { metres: 1400 }, '0 whole': { metres: 100 } };
  selection.data.connections[0].legs[0].from.station = 'c';
  selection.data.later = null;
  page.come();
  assert.deepEqual([minutes(), page.fromHere(selection).beyond], [[20, 17], true]);
  page.loads.length = 0;
  await page.at(201);
  assert.deepEqual(page.loads[0], [0, 2500]);
  // (one from a stop asks for none)
  page.list(false);
  page.loads.length = 0;
  await page.at(202);
  assert.deepEqual(page.loads, []);
});

test('a list from the nearest stop, however far that was, stays from where the visitor is as far again by half (#449)', async () => {
  const page = fromWhereOneIs({ connections: [leaving('14:30')] });
  const from = async (metres) => { await page.at(metres); return page.placeOf(page.state.selection) !== null; };
  page.list(300);
  assert.deepEqual([await from(1490), await from(1510)], [true, false]);
  // (1800 m, which is a walk of 2340 m without the footpaths; on them it was one of 2700 m to a stop far nearer than that)
  page.list(2700);
  assert.deepEqual([await from(3110), await from(3120)], [true, false]);
  page.list(2340);
  assert.deepEqual([await from(1510), await from(2690), await from(2710)], [true, true, false]);
  // (and says so while it is further than their longest walk)
  await page.at(1800);
  assert.equal(page.fromHere(page.state.selection).farther, 29);
  page.state.walk = 30;
  assert.equal(page.fromHere(page.state.selection).farther, null);
});

test('where nothing the list has leaves near enough, later connections are looked for first, then what there is is listed (#449)', async () => {
  const far = leaving('14:30');
  Object.assign(far.legs[0].from, { station: 'b', lat: 49.45 - 900 / 111_320 });
  const page = fromWhereOneIs({ later: 1, connections: [far] });
  page.list(100);
  page.state.position = { ...page.north(100), accuracy: 10 };
  const { selection } = page.state;
  for (let k = 1; k <= 4; k++) {
    const shown = page.fromHere(selection);
    assert.equal(shown.connections.length, 0, String(k));
    page.fillUp(selection, shown);
    assert.equal(page.fetched, k);
    // (while the last ones are on their way it is not yet known)
    selection.loadingLater = true;
    assert.equal(page.fromHere(selection).connections.length, 0, String(k));
    selection.loadingLater = false;
  }
  assert.equal(page.fromHere(selection).connections.length, 1);
  // (or at once where there are none later, or none can be had: the server has too many questions, or does not answer)
  for (const [none, now] of [[({ data }) => { data.later = null; }, true], [(open) => { open.laterBusy = true; }, true], [(open) => { open.failing = true; }, true], [() => {}, false]]) {
    page.list(100);
    none(page.state.selection);
    assert.equal(page.fromHere(page.state.selection).connections.length, now ? 1 : 0, String(none));
  }
});

test('what is further away takes the place of what is near enough as soon as that is out of reach, or has left, and the list is drawn anew (#449)', async () => {
  // (the near one leaves at 13:39, 2 minutes away; the other one is 15 minutes away)
  const far = leaving('14:30', 'S1');
  Object.assign(far.legs[0].from, { station: 'b', lat: 49.45 - 900 / 111_320 });
  const page = fromWhereOneIs({ connections: [leaving('13:39'), far] });
  page.list(100);
  await page.at(100);
  const { selection } = page.state;
  const listed = () => panel.connectionsShown(page.fromHere(selection), page.now).map(({ legs }) => legs.at(-1).line);
  const asShown = () => { selection.walksShown = page.ownWalks(selection); selection.seen = new Set(page.fromHere(selection).connections.map(panel.connectionKey)); };
  assert.deepEqual([listed(), page.fromHere(selection).beyond], [['U1'], false]);
  asShown();
  // (too late to set off for it, but the list has shown it: until it has left, half a minute after)
  page.now += 100;
  assert.deepEqual([listed(), page.ownWalks(selection) === selection.walksShown], [['U1'], true]);
  page.now += 51;
  assert.deepEqual([listed(), page.fromHere(selection).beyond, page.ownWalks(selection) === selection.walksShown], [['S1'], true, false]);
  assert.match(withoutComments(read('app.js')), /connectionsShown\(shown, drawnAt\)\.length \|\| \(state\.selection\.mine && ownWalks\(state\.selection\) !== state\.selection\.walksShown\)\) showSelection\(\);/);
});

test('a connection the answer has beside the others is opened as any of them, and one is told from another by all that were listed (#449)', async () => {
  // (the later one of the stop itself is listed, as the other stop is too far)
  const away = (hhmm) => { const one = leaving(hhmm, 'S1'); Object.assign(one.legs[0].from, { station: 'b', lat: 49.45 - 900 / 111_320 }); return one; };
  const page = fromWhereOneIs({ later: 1, connections: [away('14:30')] });
  page.list(100);
  const { selection } = page.state;
  Object.assign(selection, { askedWith: page.askedWithNow(), seen: new Set() });
  selection.data.also = [leaving('14:20')];
  await page.at(100);
  page.openConnection(panel.connectionKey(leaving('14:20')));
  assert.equal(page.opened.legs[0].line, 'U1');
  // (the later ones by the keyboard: it goes to the first that is new in the list, not to one that is not listed)
  page.answers = [() => ({ connections: [away('15:30')], also: [leaving('15:20')], later: null })];
  await page.loadLaterConnections(true);
  assert.equal(page.focused(), `journey ${panel.connectionKey(leaving('15:20'))}`);
});

test('the later connections from where the visitor is are asked for until the list has one of them, as many times as it fills itself at the most (#449)', async () => {
  const away = (hhmm) => { const one = leaving(hhmm, 'S1'); Object.assign(one.legs[0].from, { station: 'b', lat: 49.45 - 900 / 111_320 }); return one; };
  const asks = async (answers, { mine = 100, first = [leaving('14:20')] } = {}) => {
    const page = fromWhereOneIs({ later: 1, connections: first });
    page.list(mine);
    const { selection } = page.state;
    Object.assign(selection, { askedWith: page.askedWithNow(), seen: new Set(), filled: 4 });
    if (mine) await page.at(100);
    const asked = [];
    page.answers = answers.map((connections, k) => (since) => { asked.push(since); assert.ok(selection.loadingLater); return { connections, later: k + 2 }; });
    await page.loadLaterConnections(true);
    assert.equal(selection.loadingLater, false);
    return [asked, page.focused()];
  };
  const key = (one) => `journey ${panel.connectionKey(one)}`;
  // (those of a stop that is too far are none to the visitor)
  assert.deepEqual(await asks([[away('15:00')], [away('15:10')], [leaving('15:20')], [leaving('15:30')]]), [[1, 2, 3], key(leaving('15:20'))]);
  assert.deepEqual(await asks([[away('15:00')], [away('15:10')], [away('15:20')], [away('15:30')], [leaving('15:40')]]), [[1, 2, 3, 4], null]);
  // (where the list has only such ones, and where it is from the stop itself: the next ones as they are)
  assert.deepEqual(await asks([[away('15:00')], [away('15:10')]], { first: [away('14:20')] }), [[1], key(away('15:00'))]);
  assert.deepEqual(await asks([[away('15:00')], [away('15:10')]], { mine: false }), [[1], key(away('15:00'))]);
});

test('the earlier connections come before those listed, by the keyboard with the last of them in focus; from where the visitor is until the list has one (#470)', async () => {
  const away = (hhmm) => { const one = leaving(hhmm, 'S1'); Object.assign(one.legs[0].from, { station: 'b', lat: 49.45 - 900 / 111_320 }); return one; };
  const at = (hhmm) => Date.parse(`2026-11-16T${hhmm}:00Z`) / 1000;
  const key = (one) => `journey ${panel.connectionKey(one)}`;
  const asks = async (answers, { mine = 100, byKeyboard = true } = {}) => {
    const page = fromWhereOneIs({ later: 1, connections: [leaving('16:20')] });
    page.list(mine);
    const { selection } = page.state;
    selection.when = { kind: 'arrive', at: at('17:00') };
    Object.assign(selection.data, { earlier: at('16:20'), when: selection.when });
    Object.assign(selection, { askedWith: page.askedWithNow(), seen: new Set() });
    if (mine) await page.at(100);
    const asked = [];
    page.answers = answers.map(([connections, earlier]) => (before) => { asked.push(new Date(-before * 1000).toISOString().slice(11, 16)); assert.ok(selection.loadingEarlier); return { connections, earlier: earlier && at(earlier) }; });
    await page.loadEarlierConnections(byKeyboard);
    assert.equal(selection.loadingEarlier, false);
    return { page, selection, asked, listed: selection.data.connections.map(({ legs }) => legs[0].trip.slice(-5)) };
  };
  const one = await asks([[[leaving('15:50'), leaving('16:00')], '15:50'], [[leaving('15:40')], null]]);
  assert.deepEqual([one.asked, one.listed, one.page.focused(), one.selection.data.earlier], [['16:20'], ['15:50', '16:00', '16:20'], key(leaving('16:00')), at('15:50')]);
  // (those of a stop that is too far are none to them: the ones before; not further than now)
  const far = await asks([[[away('16:00')], '16:00'], [[leaving('15:40')], '15:40']]);
  assert.deepEqual([far.asked, far.page.focused()], [['16:20', '16:00'], key(leaving('15:40'))]);
  assert.deepEqual((await asks([[[away('16:00')], '13:30'], [[leaving('13:20')], null]])).asked, ['16:20']);
  assert.deepEqual((await asks([[[away('16:00')], '16:00'], [[leaving('15:40')], null]], { mine: false })).asked, ['16:20']);
  // (none came: the button is gone, and the first of the list has the keyboard)
  const none = await asks([[[], null]]);
  assert.deepEqual([none.page.focused(), none.selection.data.earlier], [key(leaving('16:20')), null]);
  assert.equal((await asks([[[], null]], { byKeyboard: false })).page.focused(), null);
});

test('as earlier connections come the list stays where it is and moves on to the last of them, above those it had (#470)', () => {
  // (rows of 70 px in a list of 200, below the way to the earlier ones, 40 high; the first one it had is c)
  const shown = (before, scrollTop = 0, calm = false) => {
    const page = { rows: ['c', 'd', 'e'], glide: null };
    const body = {
      scrollTop, getBoundingClientRect: () => ({ top: 300, bottom: 500 }),
      querySelector(which) {
        const at = which === '[data-journey]' ? 0 : page.rows.indexOf(/"(.*)"/.exec(which)[1]);
        const top = () => 300 + 40 + 70 * at - body.scrollTop;
        return at < 0 ? null : { dataset: { journey: page.rows[at] }, getBoundingClientRect: () => ({ top: top(), bottom: top() + 70 }) };
      },
      scrollTo(to) { page.glide = to; },
    };
    vm.runInNewContext(`${part('function showNewest(', '\n/**')}\nshowNewest`, { panelBody: body, CSS: { escape: String }, calmMotion: () => calm })(() => { page.rows = [...before, ...page.rows]; });
    return [body.scrollTop, page.glide?.top, page.glide?.behavior];
  };
  // (c stands where it stood, then at the foot of the list, with b and most of a above it)
  assert.deepEqual([shown(['a', 'b']), shown(['x', 'y', 'z', 'a', 'b'], 0, true)], [[140, 50, 'smooth'], [350, 260, 'auto']]);
  assert.deepEqual([shown([]), shown(['a', 'b'], 20)], [[0, undefined, undefined], [160, 50, 'smooth']]);
});

test('where the server has no room for the earlier connections the list says so and keeps the button; without an answer it is asked for itself (#470)', async () => {
  const page = fromWhereOneIs({ connections: [leaving('16:20')] });
  page.list(false);
  const { selection } = page.state;
  Object.assign(selection.data, { earlier: page.now + 3600, when: {} });
  Object.assign(selection, { askedWith: page.askedWithNow() });
  page.said = { ok: false, status: 503 };
  await page.loadEarlierConnections(false);
  assert.deepEqual([selection.earlierBusy, selection.loadingEarlier, selection.data.earlier, page.heard, page.asksAnew], [true, false, page.now + 3600, 'journeys.busy', undefined]);
  page.said = { ok: false, status: 500 };
  await page.loadEarlierConnections(false);
  assert.deepEqual([selection.earlierBusy, page.asksAnew], [false, true]);
  // (nothing before now is asked for)
  const { draws } = page;
  selection.data.earlier = page.now;
  await page.loadEarlierConnections(false);
  assert.equal(page.draws, draws);
  assert.match(withoutComments(read('app.js')), /else if \(event\.target\.closest\('\.earlier'\)\) loadEarlierConnections\(event\.detail === 0\);/);
  // (and once the list has answered again it is no longer so)
  selection.earlierBusy = true;
  page.takeConnections(selection, { from: {}, to: {}, connections: [], later: null });
  assert.equal(selection.earlierBusy, false);
});

test('for when one has to be there, or the last of a night, later ones come by themselves only where the visitor can reach none; one further away is listed at once (#470)', () => {
  const when = { kind: 'arrive', at: 9e9 };
  const page = fromWhereOneIs({ later: 1, connections: [leaving('14:30')] });
  page.list();
  const { selection } = page.state;
  Object.assign(selection.data, { when });
  page.state.position = { ...page.north(100), accuracy: 10 };
  const fetched = () => { page.fillUp(selection, page.fromHere(selection)); return page.fetched; };
  assert.equal(fetched(), 0);
  // (they are too late for it)
  page.now = Date.parse('2026-11-16T14:30:00Z') / 1000;
  assert.equal(fetched(), 1);
  const far = leaving('14:30');
  Object.assign(far.legs[0].from, { station: 'b', lat: 49.45 - 900 / 111_320 });
  const other = fromWhereOneIs({ later: 1, connections: [far] });
  other.list(100);
  other.state.position = { ...other.north(100), accuracy: 10 };
  assert.equal(other.fromHere(other.state.selection).connections.length, 0);
  Object.assign(other.state.selection, { here: null });
  other.state.selection.data = { ...other.state.selection.data, when };
  assert.equal(other.fromHere(other.state.selection).connections.length, 1);
});

test('connections asked for with another longest walk begin anew, without what was listed before (#449)', () => {
  const page = fromWhereOneIs({ connections: [leaving('14:30')], later: 9e9 });
  page.list(100);
  const { selection } = page.state;
  const fresh = () => ({ from: { id: 'a' }, to: { id: 'z' }, connections: [leaving('14:00')], later: 2 });
  assert.equal(page.askedWithNow(), '3 5 10');
  Object.assign(selection, { askedWith: page.askedWithNow(), seen: new Set(['x']), filled: 3, laterBusy: true });
  assert.equal(page.takeConnections(selection, fresh()).connections.length, 2);
  assert.deepEqual([[...selection.seen], selection.filled, selection.laterBusy], [['x'], 3, false]);
  page.state.walk = 20;
  assert.equal(page.takeConnections(selection, fresh()).connections.length, 1);
  assert.deepEqual([[...selection.seen], selection.filled, selection.askedWith], [[], 0, '3 5 20']);
  // (and with a kind of transport left out, #457)
  Object.assign(selection, { seen: new Set(['x']), filled: 3 });
  page.without = ['coach', 'ferry'];
  assert.equal(page.takeConnections(selection, fresh()).connections.length, 1);
  assert.deepEqual([[...selection.seen], selection.filled, selection.askedWith], [[], 0, '3 5 20 coach,ferry']);
});

test('what is said of the nearest stop is part of what a list is drawn anew for (#449)', async () => {
  const page = fromWhereOneIs({ connections: [leaving('14:30')] });
  page.list(860);
  await page.at(860);
  const { selection } = page.state;
  const before = page.ownWalks(selection);
  selection.mine = 100;
  selection.here = null;
  assert.notEqual(page.ownWalks(selection), before);
});

test('with another pace or longest walk the directions to choose from are asked for again, where a list has the stops close by (#449)', () => {
  const source = withoutComments(read('app.js'));
  const { selectionUrl } = vm.runInNewContext(`${part('function selectionUrl(', '\nasync function loadSelection(')}({ selectionUrl })`, { placeAsked, state: { lines: [], view: 'departures', board: null, change: 3, pace: 5, walk: 10 }, FIXED: false, URLSearchParams, encodeURIComponent, choiceValue: () => '' });
  const asks = (selection, first = false) => selectionUrl({ type: 'station', id: 'a', near: true, ...selection }, false, first).includes('&directions=1');
  assert.deepEqual([asks({}, true), asks({}), asks({ directionsAnew: true })], [true, false, true]);
  assert.match(source, /if \(selection\.arrival \|\| selection\.near\) selection\.directionsAnew = true;/);
  assert.match(source, /if \(data\.directions\) \{\s*delete selection\.directionsAnew;/);
});

test('while a list is open a rough position, as the one of the network in a tunnel, does not take the place of the last good one', async () => {
  const page = fromWhereOneIs({ connections: [leaving('14:30')] });
  page.list();
  await page.at(100);
  const walks = page.ownWalks(page.state.selection);
  await page.at(1300, 2500);
  assert.equal(page.ownWalks(page.state.selection), walks);
  await page.at(1300, 20);
  assert.notEqual(page.ownWalks(page.state.selection), walks);
  // (switched off)
  page.state.position = null;
  assert.equal(page.placeOf(page.state.selection), null);
});

test('later connections come by themselves where few are left that the visitor still reaches, however many they no longer do', () => {
  const page = fromWhereOneIs({ later: 1, connections: ['13:38', '13:39', '13:40', '14:30'].map((at) => leaving(at)) });
  page.list();
  const { selection } = page.state;
  page.state.position = { ...page.north(600), accuracy: 10 };
  // (all four seen before they went away from the stop)
  selection.seen = new Set(selection.data.connections.map(panel.connectionKey));
  const shown = page.fromHere(selection);
  assert.equal(panel.connectionsShown(shown, page.now).length, 4);
  page.fillUp(selection, shown);
  assert.equal(page.fetched, 1);
});

test('where the position is a rough one, or no stop is near it, a better one offers the visitor\'s own place again and does not take them away', async () => {
  const page = fromWhereOneIs();
  page.asks();
  page.stops = [{ name: 'Halt', metres: 200 }];
  page.askOwn(true);
  await page.at(200, 1800);
  // (waits a while for a better one)
  assert.equal(page.state.asking.own, 'waiting');
  page.now += 5;
  page.wait();
  await new Promise((done) => setImmediate(done));
  assert.deepEqual([page.state.asking.own, page.state.asking.said], [null, 'place.vague']);
  // (as rough as before; then a good one)
  await page.at(210, 1500);
  assert.equal(page.state.asking.said, 'place.vague');
  await page.at(210, 10);
  assert.deepEqual([page.state.asking.own, page.state.asking.said, page.state.asking.around.length, page.chosen], ['offer', '', 0, null]);
  // (none within a walk; then in a town)
  page.stops = [{ name: 'Weit', metres: 1950 }];
  page.askOwn(true);
  await new Promise((done) => setImmediate(done));
  assert.equal(page.state.asking.said, 'place.none 30');
  await page.at(300);
  assert.equal(page.state.asking.said, 'place.none 30');
  page.stops = [{ name: 'Halt', metres: 300 }];
  await page.at(1500);
  assert.deepEqual([page.state.asking.own, page.state.asking.said, page.chosen], ['offer', '', null]);
  page.askOwn(true);
  await new Promise((done) => setImmediate(done));
  assert.equal(page.chosen, 'Halt');
});

test('with a position that has grown old the question where from asks the browser anew, which says but once that none comes', () => {
  const page = fromWhereOneIs();
  page.asks();
  page.state.position = { ...page.north(200), accuracy: 10, stale: true };
  page.askOwn(true);
  assert.deepEqual([page.locates, page.state.asking.own], [1, 'waiting']);
  assert.equal(page.placeRefused('locate.failed'), true);
  assert.deepEqual([page.state.asking.own, page.state.asking.said], ['refused', 'locate.failed']);
});

test('to and from a stop: two buttons as wide as each other at its foot, the ring of the keys of the band on them; start and destination in a box, each with room for a finger; the visitor\'s own place as the map shows it', () => {
  const css = read('style.css');
  assert.match(css, /\.where-foot button \{ display: flex; flex: 1 1 0; [^}]*min-width: 0; min-height: 52px;/);
  assert.match(css, /\.where-foot small \{ display: block; [^}]*color: var\(--text-muted\); font-size: 12\.5px; font-weight: 400; \}/);
  assert.match(css, /\.panel:has\(\.whence-key:focus-visible\) \.way-to, \.panel:has\(\.where-key:focus-visible\) \.way-from \{ outline: 2px solid var\(--accent\);/);
  assert.match(css, /\.ends :is\(\.end, \.when-open\) \{[^}]*min-height: 44px;/);
  // (the button that swaps them level with the line between the two, whatever is below them in the box, #470)
  assert.match(css, /\.ends-box \{ grid-row: 1 \/ 3; display: grid; grid-template-rows: subgrid;/);
  assert.match(css, /\.to-now::after \{ content: ""; position: absolute; top: calc\(50% - 22px\); height: 44px;/);
  // (and the one that opens what they are searched with level with the time, #457)
  assert.match(css, /\.ends :is\(\.swap, \.tune\) \{[^}]*width: 36px; height: 36px;/);
  assert.match(css, /\.ends :is\(\.swap, \.tune\)::after \{ content: ""; position: absolute; inset: -4px; \}/);
  // (the town below the name, as in the search)
  assert.match(css, /\.ends \.in-town \{ display: grid; \}/);
  assert.match(css, /span\.here \{[^}]*background: var\(--location\);/);
  assert.match(css, /@media \(forced-colors: active\) \{ span\.here \{ forced-color-adjust: none; \} \}/);
  // (nothing turns for those who want less motion; the arrows go the other way where one reads from the right)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.own\.waiting \.icon \{ animation: none !important; \}/);
  assert.match(css, /:root\[dir="rtl"\] \.where-foot \.icon \{ transform: scaleX\(-1\); \}/);
});

test('the cone is drawn anew only where it shows', () => {
  const page = facingMap();
  const draws = (way) => {
    page.draws = 0;
    page.points(way, 0.5);
    return page.draws;
  };
  page.press();
  page.points(0);
  assert.equal(draws(90), 0);
  page.moves(11, 49);
  assert.ok(draws(180) > 0);
  page.loses();
  assert.equal(draws(270), 0);
  page.moves(11, 49);
  // (the map moved away by hand)
  page.tell('movestart', { originalEvent: {} });
  page.centre = [12, 49];
  assert.equal(draws(0), 0);
});

// ---------- the connections as a board (#438) ----------

test('the connections to a stop have the button of the board as a stop has, and one of them that is open has not (#438)', () => {
  const app = withoutComments(read('app.js'));
  // (wherever the buttons of the details are shown: with their first answer, and as the page holds them)
  assert.match(app, /if \(first && ofJourney\(selection\)\) \{\s*showAddress\([^;]*\);\s*shareable\(true, canBeBoard\(selection\.type\)\);/);
  assert.match(app, /shareable\(true, canBeBoard\(type\)\);\s*markLost\(\);/);
  // opened from its address it keeps the board it has there, and the map shows both its ends
  assert.match(app, /const search = queryOf\(found\.type, location\.search\);/);
  assert.match(app, /if \(found\.type === 'journeys'\) \{\s*const board = readBoard\(location\.search\);\s*const when = whenOf\(whenAsked\(\), now\(\)\);\s*if \(board !== state\.board\) setBoard\(board\);\s*select\([^;]*, fit: !mapStays, kept: mapStays, [^;]*\);\s*if \(\(loaded \|\| board !== null\) && !mapStays\) showBoardPlaces\(\[found\.from, found\.to\]\);/);
  // opened from the page it is small, also where the board of the stop it is opened from is open
  assert.match(app, /if \(state\.board !== null && !\(type === 'station' \|\| \(type === 'journeys' && more\.addressed\)\)\) setBoard\(null, false\);/);
  // made a board, it brings both ends into view, where the ways between them are not there yet
  assert.match(app, /if \(share !== null && state\.selection\?\.type === 'journeys' && at && state\.selection\.fit\) showBoardPlaces\(\[at\.from, at\.to\]\);/);
});

test('while the connections of a board load, are too many to search for or do not come, its head stays and the word stands alone, without a button (#438)', () => {
  const app = withoutComments(read('app.js'));
  assert.match(app, /if \(type === 'journeys' && state\.board !== null\) return journeysBoardHeadNow\(\{ from: start, to: goal,[^}]*\}\);/);
  for (const [name, text] of [['waitForList', "''"], ['showBusy', 'text, '], ['lostLoad', "t\\('panel\\.loadFailed'\\)"]]) {
    const body = new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`).exec(app)[0];
    assert.match(body, new RegExp(`boardMessage\\(${text}`), name);
  }
});

test('the rows of a board of connections: narrow, the times stand below the way; too long, the walks between rides go, never a ride (#438)', () => {
  const css = read('style.css');
  const narrow = /@container rows \(max-width: 25\.2em\) \{\n([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
  assert.match(narrow, /\.board-rows\.conns \{ grid-template-columns: auto minmax\(0, 1fr\) auto; \}/);
  assert.match(narrow, /\.conns \.beside \{ display: inline; \}/);
  // (its delays grey with the rest, once they are old)
  assert.match(css, /#panel\.stale :is\(\.row\.journey, \.conns\) \.flag \{ background: var\(--delay-none\); \}/);
  const app = withoutComments(read('app.js'));
  const fit = /function fitWays\(rows\) \{[\s\S]*?\n\}/.exec(app)[0];
  assert.match(fit, /parts\(row, '\.between'\)\) walk\.hidden = true/);
  assert.doesNotMatch(fit, /\.ride/);
  // (when a late train was planned goes only where that saves a line, not wherever there are two: counted with it and without it)
  assert.match(fit, /const counted = [^;]*lines\(plan\)[^;]*;\s*for \(const plan of plans\) leave\(plan, true\);\s*const room = [^;]*lines\(plan\) === counted\.get\(plan\)/);
  // (a dot with nothing after it on its line is not seen; the next of what is to be seen, as a narrow board leaves some out)
  // (nor does it break the stop and the time it belongs to)
  assert.match(fit, /const lines = \(plan\) => linesOf\(boxes\(plan\.closest\('\.long, \.small'\)\)\) \+ linesOf\(\[\.\.\.plan\.parentElement\.getClientRects\(\)\]\);/);
  assert.match(css, /\.conns \.plan \{ white-space: nowrap; \}/);
  assert.match(fit, /dot\.style\.visibility = 'hidden'/);
  assert.match(fit, /getClientRects\(\)\.length/);
});

/**
 * Runs what fills a board of connections (#438), with room for so many rows:
 * the trains leave every ten minutes from `now` on, five in an answer.
 */
function filledBoard({ room, selection = {}, waiting = false, answers = () => ({ ok: true }) }) {
  const page = { asked: [], now: 1_000_000, clock: 0, drawn: 0 };
  const from = (since) => Array.from({ length: 5 }, (_, k) => ({ departure: Math.ceil(since / 600) * 600 + 600 * k }));
  const answer = (since) => ({ connections: from(since), later: from(since)[4].departure + 60 });
  const rows = () => page.selection.data.connections.filter(({ departure }) => departure >= page.now).map((_, k) => ({ hidden: k >= page.room, offsetHeight: 10, classList: { contains: () => false }, getBoundingClientRect: () => ({ bottom: 10 * (k + 1) }) }));
  const context = {
    givenLive: panel.givenLive, state: { board: 50 }, FILLED: 4, now: () => page.now, Date: { now: () => page.clock }, connectionKey: ({ departure }) => departure,
    connectionsShown: ({ connections }, at) => connections.filter(({ departure }) => departure >= at), fromHere: ({ data }) => data,
    panelBody: { querySelectorAll: () => rows().filter(({ hidden }) => !hidden), querySelector: () => (rows().length ? { children: rows(), getBoundingClientRect: () => ({ bottom: 10 * page.room + 5 }) } : null) },
    renewConnections: (data, more, since) => ({ connections: [...data.connections.filter(({ departure }) => departure < since), ...more.connections, ...data.connections.filter(({ departure }) => departure >= more.later)], later: Math.max(data.later, more.later) }),
    boardShown: ({ connections }, context) => ({ shown: context.connectionsShown({ connections }, page.now), about: {} }), journeysContext: () => ({ waiting, connectionsShown: context.connectionsShown }),
    selectionUrl: ({ since }) => since,
    askServer: async (since) => { page.asked.push((since - page.now) / 60); const said = answers(page.asked.length); if (!said) throw new Error('lost'); return { ...said, json: async () => answer(since) }; },
    showSelection: () => { page.drawn += 1; page.filling = page.fillBoard(); },
  };
  const { fillBoard, taken } = vm.runInNewContext([...constants(['LATER_MS']), part('function taken(', '\n/**\n * Connections as they came'), part('/** The connections a board has room for', '\n/** The head of such a board as it is now'), '({ fillBoard, taken })'].join('\n'), context);
  Object.assign(page, { room, fillBoard, state: context.state, selection: context.state.selection = { type: 'journeys', boardFilled: 0, askedWith: '5 2 10', data: taken(answer(page.now)), ...selection } });
  // (until it asks for nothing more)
  page.fill = async () => { page.filling = page.fillBoard(); for (let last; last !== page.filling;) { last = page.filling; await last; } };
  // (the list's own question, each minute: the next ones from now on, before those held)
  page.refresh = async () => { const fresh = taken(answer(page.now)); const { data } = page.selection; page.selection.data = { connections: [...fresh.connections, ...data.connections.filter(({ departure }) => departure >= fresh.later)], later: Math.max(fresh.later, data.later) }; page.selection.boardFilled = 0; await page.fill(); };
  return page;
}

test('a board of connections asks for the next ones while it has room for a row, at most four times after each refresh (#438)', async () => {
  const eight = filledBoard({ room: 8 });
  await eight.fill();
  assert.equal(eight.asked.length, 1);
  assert.equal(eight.selection.data.connections.length, 10);
  // (five fill it)
  const five = filledBoard({ room: 5 });
  await five.fill();
  assert.deepEqual(five.asked, []);
  // (a screen on end, with room for more than four further answers)
  const many = filledBoard({ room: 60 });
  await many.fill();
  assert.equal(many.asked.length, 4);
  await many.refresh();
  assert.equal(many.asked.length, 8);
});

test('what a board of connections shows after the next ones is asked for again every five minutes, one question each (#438)', async () => {
  const page = filledBoard({ room: 8 });
  await page.fill();
  const times = [];
  for (let minute = 1; minute <= 20; minute++) {
    page.now += 60; page.clock += 60_000;
    const before = page.asked.length;
    await page.refresh();
    if (page.asked.length > before) times.push([minute, page.asked.length - before]);
    // (nothing in view is older than that)
    assert.ok(page.selection.data.connections.filter(({ departure }) => departure >= page.now).slice(0, 8).every(({ got }) => page.clock - got < 5 * 60_000));
  }
  assert.deepEqual(times, [[5, 1], [10, 1], [15, 1], [20, 1]]);
});

test('a train that makes up time stays on the board: what is asked for again begins right after the row before it (#438)', () => {
  const since = (connections, also = [], realtimeAt = 390) => {
    const context = {
      givenLive: panel.givenLive, LATER_MS: 300_000, now: () => 0, Date: { now: () => 400_000 }, connectionKey: ({ departure }) => departure, connectionsShown: ({ connections: rows }) => rows, fromHere: ({ data }) => ({ connections: [...data.connections, ...data.also].sort((a, b) => a.departure - b.departure) }),
      boardRows: () => 9, roomForRow: () => false, journeysContext: () => ({}), boardShown: ({ connections: rows }) => ({ shown: rows, about: {} }),
    };
    return vm.runInNewContext(`${part('/** The connections a board has room for', '\n/**')}\n${part('function boardNeeds(', '\n/**')}\nboardNeeds`, context)({ data: { now: 400, realtimeAt, connections, also, later: 9000 } })?.since ?? null;
  };
  const fresh = (departure) => ({ departure, got: 390_000 });
  const old = (departure) => ({ departure, got: 0 });
  assert.equal(since([fresh(1000), fresh(1600), old(2200), old(2800)]), 1601);
  // (two that leave at once: after the one before both)
  assert.equal(since([fresh(1000), fresh(2200), old(2200)]), 1001);
  // (the first of the list: from when it leaves; one listed beside the others is not what the server counts from)
  assert.equal(since([old(1000), old(1600)]), 1000);
  assert.equal(since([fresh(1000), old(2200)], [fresh(1600)]), 1001);
  assert.equal(since([fresh(1000), fresh(1600)]), null);
  // (one given without realtime data at once, where the list has them: not only after five minutes, #462)
  const early = (departure) => ({ ...fresh(departure), noRealtime: true });
  assert.equal(since([fresh(1000), fresh(1600), early(2200), early(2800)]), 1601);
  assert.equal(since([fresh(1000), early(1600)], [], null), null);
});

test('a board for when one has to be there, or the last of a night, fills up with the ones before, and asks for those again (#470)', () => {
  const needs = (connections, { room = false, rows = 9, earlier = 700, end = connections.length } = {}) => {
    const context = {
      givenLive: panel.givenLive, LATER_MS: 300_000, now: () => 600, Date: { now: () => 400_000 }, connectionKey: ({ departure }) => departure, fromHere: ({ data }) => data,
      boardRows: () => rows, roomForRow: () => room, journeysContext: () => ({}), boardShown: ({ connections: all }) => ({ shown: all.slice(0, end), about: { end } }),
    };
    const asked = vm.runInNewContext(`${part('/** The connections a board has room for', '\n/**')}\n${part('function boardNeeds(', '\n/**')}\nboardNeeds`, context)({ data: { now: 400, realtimeAt: 390, connections, also: [], later: 9000, earlier } });
    return asked && { ...asked };
  };
  const fresh = (departure) => ({ departure, got: 390_000 });
  const old = (departure) => ({ departure, got: 0 });
  assert.deepEqual([needs([fresh(1000), fresh(1600)], { room: true }), needs([fresh(1000), fresh(1600)]), needs([fresh(1000)], { room: true, earlier: null }), needs([fresh(1000)], { room: true, earlier: 600 })], [{ before: 700 }, null, null, null]);
  // (up to right before the one after it, the last of the old ones first; not one there is no room for, nor a later one)
  assert.deepEqual(needs([old(1000), old(1600), fresh(2200), fresh(2800)]), { before: 2200 });
  assert.equal(needs([old(1000), fresh(1600), fresh(2200)], { rows: 2 }), null);
  assert.equal(needs([fresh(1000), old(1600)], { end: 1 }), null);
  // (what comes takes the place of what was held there)
  const app = withoutComments(read('app.js'));
  assert.match(app, /if \(more\) selection\.data = asked\.before \? renewEarlier\(selection\.data, taken\(more\), asked\.before\) : renewConnections\(selection\.data, taken\(more\), asked\.since\);/);
});

test('a board that ends with the connection that matters gives up the first rows where there is no room for all, and keeps the name of their day (#470)', () => {
  // (each row as high as it says; the names of the days stand over theirs)
  const fit = (rows, room, toEnd = true) => {
    const nodes = rows.map(([name, height]) => ({ name, height, hidden: false, classList: { contains: (which) => name.split(' ').includes(which) }, getBoundingClientRect() { let bottom = 0; for (const one of nodes) { if (!one.hidden) bottom += one.height; if (one === this) return { bottom, top: bottom - one.height }; } return null; } }));
    const list = { children: nodes, classList: { contains: (which) => which === 'to-end' && toEnd }, querySelectorAll: () => [], getBoundingClientRect: () => ({ bottom: room }) };
    vm.runInNewContext(`${part('/** Fits the rows of a board to its blocks', '\n/** How many lines')}\nfitRows()`, { panelBody: { querySelectorAll: () => [list], querySelector: () => null }, shareBoard() {}, fitWays() {}, Infinity, Math });
    return nodes.filter(({ hidden }) => !hidden).map(({ name }) => name);
  };
  const night = [['conn a', 20], ['conn b', 20], ['conn c', 20], ['day end', 10]];
  assert.deepEqual([fit(night, 70), fit(night, 69), fit(night, 30), fit(night, 25), fit(night, 5)], [['conn a', 'conn b', 'conn c', 'day end'], ['conn b', 'conn c', 'day end'], ['conn c', 'day end'], ['conn c'], ['conn c']]);
  // (the name of a day stays while one of its rows does, and goes before the last of them)
  const days = [['day today', 10], ['conn a', 20], ['conn b', 20], ['day tomorrow', 10], ['conn c', 20], ['day end', 10]];
  assert.deepEqual([fit(days, 89), fit(days, 69), fit(days, 39)], [['day today', 'conn b', 'day tomorrow', 'conn c', 'day end'], ['day tomorrow', 'conn c', 'day end'], ['conn c', 'day end']]);
  // (any other keeps the first ones)
  assert.deepEqual(fit([['conn a', 20], ['day tomorrow', 10], ['conn b', 20]], 45, false), ['conn a']);
});

test('while the server has no time to search, old delays are said to be old, not that the page is offline (#438)', async () => {
  const lost = (selection, delays = true) => {
    const context = { state: { selection }, formatWhen: (at) => `13:${at}`, now: () => 300, STALE_S: 120, shownAt: ({ answeredAt }) => answeredAt, staleness: () => (selection.failing ? 1 : 0), heldShown: ({ failing, connecting }) => Boolean(failing || connecting), showsDelays: () => delays, t: (key, { time }) => en[key].replace('{time}', time) };
    return vm.runInNewContext(`${part('/** Whether the open connections', '\n/**')}\n${part('function lostSince(', '\n/**')}\nlostSince()`, context);
  };
  const busy = { type: 'journeys', busy: 5, answeredAt: 38 };
  assert.equal(lost(busy), 'As of 13:38 · delays not current');
  // (where none is shown, or not for long yet, or there is an answer: nothing; and offline as ever)
  assert.equal(lost(busy, false), null);
  for (const selection of [{ ...busy, answeredAt: 200 }, { ...busy, busy: undefined }, { ...busy, type: 'station' }]) assert.equal(lost(selection), null);
  assert.equal(lost({ ...busy, failing: true }), 'As of 13:38 · offline · delays not current');
  // (the same three parts in every language, the first two those of the note without old delays)
  for (const file of fs.readdirSync(new URL('locales/', publicDir))) {
    const { default: texts } = await import(`../public/locales/${file}`);
    const parts = texts['panel.offlineStale'].split(' · ');
    assert.deepEqual([parts.length, parts.slice(0, 2).join(' · ')], [3, texts['panel.offline']], file);
  }
  // (the grey dot, not the red one of a connection lost)
  const app = withoutComments(read('app.js'));
  assert.match(app, /class: `connection warning\$\{state\.selection\.failing \? '' : ' connecting'\}`/);
});

test('the small print of a board of connections is never too small to read, and its head is as large before its first answer (#438)', () => {
  const css = read('style.css');
  const rule = (selector) => css.split('\n').find((line) => line.startsWith(`${selector} {`)) ?? '';
  assert.match(rule('.conns .small'), /font-size: max\(12px, 0\.58em\);/);
  assert.match(rule('.conns .long'), /font-size: max\(12px, 0\.66em\);/);
  assert.match(rule('  .conns .long'), /font-size: max\(12px, 0\.58em\);/);
  assert.match(rule('.conns .way .walk'), /font-size: max\(12px, 0\.62em\);/);
  assert.match(rule('.conns .flag'), /font-size: max\(10\.5px, 0\.5em\);/);
  // (where the small print is at its least, what is larger in it is so by less)
  assert.match(rule('.conns .first'), /font-size: min\(1\.29em, 1\.1em \+ 5 \* \(1em - 12px\)\);/);
  // (its head has neither jumped nor been cut as the answer comes; a long word breaks rather than being cut)
  assert.match(rule('.panel .panel-head.board-head h2'), /grid-area: title; padding-inline-end: 122px; font-size: 1\.3em; overflow-wrap: anywhere;/);
  // (nor its name wraps anew once the buttons beside it are there, or the walk from home on a wall)
  assert.doesNotMatch(css, /\.boardable \.board-head h2/);
  assert.match(withoutComments(read('app.js')), /return journeysBoardHeadNow\(\{ from: start, to: goal, home: HOME \?\? 0 \}\);/);
  // (a delay of two digits or more is wider than the room up to what follows: clear of the walk, and of the sign)
  assert.match(rule('.conns .ride:has(.flag.wide)'), /margin-inline-end: max\(0\.2em, 21px - 0\.81em\);/);
  assert.match(rule('.conns .step:is(:has(.sign), :last-child) .ride:has(.flag.wide)'), /margin-inline-end: max\(0\.85em, 21px - 0\.16em\);/);
  assert.match(rule('.conns .minutes .in'), /font-size: max\(12px, 0\.7em\);/);
  assert.match(rule('.board-head .sub .walk'), /white-space: nowrap;/);
  // (narrow, a row's way has the room its own minutes leave, not that of the longest on the board, so that no walk goes that has room)
  const narrow = /@container rows \(max-width: 25\.2em\) \{\n([\s\S]*?)\n\}/.exec(css.slice(css.indexOf('.conns .way')))?.[1] ?? '';
  assert.match(narrow, /\.conns > li\.conn \{ grid-template-columns: auto minmax\(0, 1fr\) auto; \}/);
  // (at the edge of the screen a finger has 44 px for the buttons of a board that fills it: what is above them, and the rest below)
  assert.match(css, /:root\[data-board="alone"\] \.panel :is\(\.close, \.share, \.board-toggle, \.board-gear\)::after \{ inset: -8px -6px -4px; \}/);
});

test('a board of connections asks for no more while the connection is lost, while others are on their way, or the server is too busy (#438)', async () => {
  for (const selection of [{ failing: true }, { laterBusy: true }, { busy: 1 }, { loadingLater: true }, { asking: {} }, { left: true }]) {
    const page = filledBoard({ room: 8, selection });
    await page.fill();
    assert.deepEqual(page.asked, [], JSON.stringify(selection));
  }
  const waiting = filledBoard({ room: 8, waiting: true });
  await waiting.fill();
  assert.deepEqual(waiting.asked, []);
  // (an answer that does not come, or too many questions: not at once again, but after the list's own question)
  for (const said of [null, { ok: false, status: 503 }]) {
    const page = filledBoard({ room: 8, answers: () => said });
    await page.fill();
    assert.deepEqual([page.asked.length, page.selection.loadingLater], [1, false]);
    await page.refresh();
    assert.equal(page.asked.length, 2);
  }
  // (made small again, or closed, while it asks: what comes is kept, and it asks no further)
  const small = filledBoard({ room: 60 });
  const asked = small.fill();
  small.state.board = null;
  await asked;
  assert.deepEqual([small.asked.length, small.selection.data.connections.length], [1, 10]);
  const app = withoutComments(read('app.js'));
  assert.match(/function takeConnections\([\s\S]*?\n\}/.exec(app)[0], /selection\.boardFilled = 0;[\s\S]*mergeConnections\(kept, taken\(data\)\)/);
  assert.match(/function setBoard\([\s\S]*?\n\}/.exec(app)[0], /state\.selection\.boardFilled = 0;/);
  assert.match(app, /selection\.data = add\(selection\.data, taken\(more\)\);/);
  // (after each fitting: drawn anew, or in another size)
  assert.match(app, /function renderJourneysBoard\([\s\S]*?fitJourneysBoard\(\);\s*\}/);
  // (and the map, of another size then, goes to their ways again, but for one the rider has moved)
  assert.match(app, /else \{\s*if \(state\.selection\?\.type === 'journeys'\) state\.selection\.fit = true;\s*fitJourneysBoard\(\);\s*\}\s*\}\)\.observe\(panel\);/);
});

/** Runs what writes the address of a wall (#438). */
function wallAddress({ board = null, asked = null, fixed = false, selection = null, at = '', display = false, viewAsked = false }, ...how) {
  const context = {
    map: { getCenter: () => ({ lat: 49.45, lng: 11.06 }), getZoom: () => 12 }, MODES: ['bus', 'tram'], language: 'de', ASKED: asked && { fixed, settings: asked }, displayQuery: (shown) => shown, whenHere: () => null,
    state: { theme: 'auto', colorBy: 'mode', flags: true, times: 'both', clock: true, enabled: new Set(['bus', 'tram']), extra: [], lines: [], change: 5, pace: 4, walk: 15, board, selection, display, viewAsked }, leftOut: () => ['coach'], here: () => at, parseAddress,
  };
  const { displaySearch } = vm.runInNewContext(`${part('/**\n * The query of an address for what is shown, as a display', '\n/** Puts what is shown into the address')}\n({ displaySearch })`, context);
  const { board: share, settings: { change, pace, walk, without, home, view } } = displaySearch(...how);
  if (selection || at) return view && view.zoom;
  // (an array of the page's own is another one than the test's)
  return { board: share, change, pace, walk, without: [...without], home };
}

/** Presses "As a wall screen" with what is open: the address it goes to, up to its query, and what the query is made with. */
function wallStarted(selection, at = 'stop/a/to/b') {
  const page = { to: null, asked: null };
  const context = {
    state: { selection }, URL, document: { baseURI: 'https://example.org/map/' }, here: () => at, now: () => 1000, placeOf: ({ place }) => place ?? null, fromHere: ({ data }) => data,
    homeStart: (list, at) => { assert.equal(at, 1000); return list.starts; }, displaySearch: (...asked) => { page.asked = asked; return '?q'; }, location: { set href(to) { page.to = to; } }, $: () => ({ addEventListener: (type, run) => { page.press = run; } }),
  };
  vm.runInNewContext(part("$('wall-start').addEventListener(", '\n/**'), context);
  page.press();
  return JSON.parse(JSON.stringify([page.to, ...page.asked]));
}

test('the map of a wall follows the ways of its connections: its address says where the map is only where the rider had moved it (#438)', () => {
  const at = 'stop/a/to/b', open = { type: 'journeys' };
  assert.deepEqual([wallAddress({ selection: open, at }, true, { path: at, home: 9 }), wallAddress({ selection: { ...open, kept: true }, at }, true, { path: at, home: 9 })], [null, 12]);
  // (what the wall itself writes into its address, as its map takes another size: also while its connections are not there yet)
  const wall = { display: true, fixed: true, asked: {}, at };
  assert.deepEqual([wallAddress({ ...wall, selection: open }, true), wallAddress(wall, true), wallAddress({ ...wall, viewAsked: true }, true)], [null, null, 12]);
  // (a stop, a line, one connection, details left by Back: as ever)
  for (const selection of [{ type: 'station' }, { type: 'line' }, { type: 'connection' }, { ...open, left: true }]) assert.equal(wallAddress({ selection, at: 'stop/a' }, true), 12, selection.type);
  assert.equal(wallAddress({ at: 'stop/a', display: true, asked: {} }, false), 12);
});

/** What brings the map to the ways of a list (#438): where it was put, and what there is to change about it. */
function listOnMap({ board = null, follow = false, ...more } = {}) {
  const page = { put: [], located: 0, dragging: false, inSight: [], at: 0, size: { x: 412, y: 770 } };
  const data = { from: { lat: 49, lon: 10 }, to: { lat: 49, lon: 12 } };
  const selection = { type: 'journeys', data, fit: true, onMap: { ways: [], walks: [], missing: ['a'] }, ...more };
  const context = {
    state: { selection, board, follow }, wholeList: panel.wholeList, fromHere: (one) => one.data, glideNow: () => ({ glides: true }), showLocating: () => { page.located += 1; },
    panel: { classList: { contains: (name) => name === 'dragging' && page.dragging } }, inSight: (points) => !points.length || page.inSight.includes(points[0]), fitClear: (points, how) => page.put.push([points[0], how.glides ? 'glides' : how.duration]),
    map: { on: (event, run) => { assert.equal(event, 'movestart'); page.move = run; } }, boardSize: () => 1, viewSize: page.size, performance: { now: () => page.at },
  };
  const { fitList, letGo, bring, bringAgain } = vm.runInNewContext(`${part('/**\n * The map on the ways of the connections of a list', '\n/** The open stop as the start')}\n({ fitList, letGo, bring, bringAgain })`, context);
  return Object.assign(page, { selection, state: context.state, letGo, bring, resized: (y, at) => { Object.assign(page.size, { y }); page.at = at; bringAgain(); }, come: (ways, missing = []) => { Object.assign(selection.onMap, { ways, missing }); fitList(selection, ways); }, again: () => fitList(selection, []) });
}
const way = (at) => ({ path: [at, 10, at, 12], stops: [{ lat: at, lon: 10 }, { lat: at, lon: 12 }] });

test('the map goes to the ways of a list once the first of them are there, and later for one that is out of sight (#438)', () => {
  const page = listOnMap();
  page.come([], ['a']);
  assert.deepEqual(page.put, []);
  page.come([way(49)], ['b']);
  page.again();
  assert.deepEqual([page.put, page.selection.onMap.fitting], [[[49, 'glides']], true]);
  // (of the next one some of it is in view, and of the one after that not)
  page.inSight = [50];
  page.come([way(50)]);
  assert.equal(page.put.length, 1);
  page.come([way(51)]);
  assert.deepEqual(page.put[1], [51, 'glides']);
  // (where one only walks there is no way to wait for)
  const walked = listOnMap({ onMap: { ways: [], walks: [{ points: [{ lat: 48, lon: 10 }, { lat: 49, lon: 12 }] }], missing: [] } });
  walked.again();
  assert.deepEqual(walked.put, [[48, 'glides']]);
});

test('what the map is brought to while a phone\'s keyboard is still up it is brought to again once that has gone (#438)', () => {
  // (the page is as high as what the keyboard leaves of the screen, in some browsers)
  const chosen = (more = {}) => {
    const page = listOnMap(more);
    page.size.y = 450;
    page.come([way(49)]);
    page.selection.onMap.fitting = false;
    return page;
  };
  const page = chosen();
  page.resized(770, 300);
  assert.deepEqual([page.put, page.selection.onMap.fitting], [[[49, 'glides'], [49, 'glides']], true]);
  // (once: nothing has changed after that)
  page.resized(770, 400);
  assert.equal(page.put.length, 2);
  // (a keyboard that comes up leaves the map as it is, and so does one that goes long after)
  const later = listOnMap();
  later.come([way(49)]);
  later.resized(450, 300);
  later.resized(770, 5000);
  assert.equal(later.put.length, 1);
  // (nor where the rider has moved the map meanwhile, or has opened something else)
  const moved = chosen();
  moved.move({ originalEvent: {} });
  moved.resized(770, 300);
  const left = chosen();
  left.state.selection = { type: 'station' };
  left.resized(770, 300);
  assert.deepEqual([moved.put.length, left.put.length], [1, 1]);
  // (a map that takes its new size as it is brought there is not brought there twice)
  const taking = listOnMap();
  let times = 0;
  taking.size.y = 450;
  taking.bring(() => { times += 1; taking.resized(770, 0); });
  assert.equal(times, 1);

  const app = withoutComments(read('app.js'));
  // (a line and a town that are searched for as well)
  assert.match(app, /const show = \(box\) => bring\(\(\) => fitMap\(box, \{ padding: clearOfCards\(\), maxZoom: LINE_ZOOM, \.\.\.glide \}\)\);/);
  assert.match(app, /bring\(\(\) => fitMap\(\[\[west, south\], \[east, north\]\], \{ padding: clearOfCards\(\), maxZoom: TOWN_ZOOM \}\)\);/);
  // (with the sheet on its way to as high as it is by itself in the page as it is now)
  assert.match(app, /fitQuestion\(\);\s*if \(sheetNatural !== null\) restNatural\(false\);\s*bringAgain\(\);\s*\}\);/);
});

test('once the rider has moved the map it stays where they put it, until the list or the board is opened anew (#438)', () => {
  const page = listOnMap();
  page.come([way(49)]);
  // (what the page does by itself is no hand)
  page.move({});
  assert.equal(page.selection.kept, undefined);
  page.move({ originalEvent: {} });
  page.come([way(51)]);
  page.selection.fit = true;
  page.again();
  assert.deepEqual([page.selection.kept, page.put.length], [true, 1]);
  // (nor where a display has its section of the map in its address)
  const display = listOnMap({ kept: true, fit: false });
  display.come([way(49)]);
  assert.deepEqual(display.put, []);
  // (nothing of this with something else open, or nothing)
  for (const selection of [null, { type: 'station' }]) {
    page.state.selection = selection;
    page.move({ originalEvent: {} });
    assert.equal(selection?.kept, undefined);
  }
  // (the list asked for last wins over a map that follows the visitor's position)
  const led = listOnMap({ follow: true });
  led.come([way(49)]);
  assert.deepEqual([led.state.follow, led.located, led.put.length], [false, 1, 1]);

  const app = withoutComments(read('app.js'));
  // (and the button of the position, pressed after that, over the list; as does the walk there, asked to be shown)
  assert.match(app, /state\.follow = true;\s*keepMap\(\);/);
  assert.match(app, /function showWalk\(\) \{[^;]*;[^;]*;\s*roomForCross\(\);\s*keepMap\(\);\s*fitPoints\(/);
  // opened from the page, by Back, or as a board: to the ways, also where the map was moved before
  assert.match(app, /state\.selection = \{ type, id, data: null, opening: true, \.\.\.\(type === 'journeys' && \{ fit: true \}\), \.\.\.more, back \};/);
  assert.match(app, /if \(type === 'journeys'\) Object\.assign\(back\.selection, \{ fit: true, kept: false \}\);[\s\S]*?showSelection\(onItsWay\);\s*if \(type === 'journeys' && back\.selection\.fit\) showBoardPlaces\(\[data\.from, data\.to\]\);/);
  assert.match(app, /if \(state\.selection\?\.type === 'journeys' && share !== null\) Object\.assign\(state\.selection, \{ fit: true, kept: false \}\);\s*else if \(state\.selection\?\.type === 'journeys' && written\) state\.selection\.fit = true;\s*showSelection\(\);/);
});

test('beside a board the map is on the ways at once, and while its edge is dragged only once that is let go (#438)', () => {
  const page = listOnMap({ board: 50 });
  page.dragging = true;
  page.come([way(49)]);
  assert.deepEqual(page.put, []);
  page.dragging = false;
  page.letGo();
  assert.deepEqual(page.put, [[49, 0]]);
  // (on a wall the map glides to a way that comes later)
  page.come([way(51)]);
  assert.deepEqual(page.put[1], [51, 'glides']);
  // (not where it fills the screen, without a map; nor where something else is open)
  const alone = listOnMap({ board: 100 });
  alone.come([way(49)]);
  alone.state.selection = { type: 'station' };
  alone.letGo();
  assert.deepEqual(alone.put, []);
  assert.match(withoutComments(read('app.js')), /panel\.classList\.remove\('dragging'\);\s*writeBoard\(\);\s*letGo\(\);/);
});

test('"As a wall screen" keeps what connections are asked for with and how long the walk from home is, and fills the screen where they were a list (#438)', () => {
  assert.deepEqual(wallAddress({}, true, { path: 'stop/a/to/b', home: 9 }), { board: 100, change: 5, pace: 4, walk: 15, without: ['coach'], home: 9 });
  // (a board is as large as it was; from a stop there is no walk to it, nor from right beside it)
  for (const home of [null, 0]) assert.deepEqual(wallAddress({ board: 50 }, true, { path: 'stop/a/to/b', home }), { board: 50, change: 5, pace: 4, walk: 15, without: ['coach'], home: null });
  // (a stop, a line, one connection, the map alone: as ever, none of these)
  assert.deepEqual(wallAddress({}, true, null), { board: null, change: null, pace: null, walk: null, without: [], home: null });
  for (const selection of [{ type: 'station', data: {} }, { type: 'line', data: {} }, { type: 'connection', data: {}, place: {} }, { type: 'journeys', data: { starts: {} }, place: {}, left: true }, null]) {
    assert.deepEqual(wallStarted(selection, 'stop/a'), ['/map/stop/a?q', true, null]);
  }
  assert.deepEqual(wallStarted(null, ''), ['/map/?q', true, null]);
  // (connections from where the visitor is start at the stop they walk to, which the wall does not find by itself: homeStart; the others, and
  // those still to come, where they do)
  assert.deepEqual(wallStarted({ type: 'journeys', data: { starts: { path: 'stop/c/to/b', home: 8 } }, place: {} }), ['/map/stop/c/to/b?q', true, { path: 'stop/c/to/b', home: 8 }]);
  for (const selection of [{ type: 'journeys', data: {} }, { type: 'journeys', data: null, place: {} }]) assert.deepEqual(wallStarted(selection), ['/map/stop/a/to/b?q', true, { path: 'stop/a/to/b', home: null }]);
  // (the address a display writes as its map moves keeps what it had, also while nothing is open, as where a stop is gone)
  const asked = { change: 8, pace: 3, walk: 5, without: ['longdistance'], home: 12 };
  assert.deepEqual(wallAddress({ board: 70, asked, fixed: true }, true), { board: 70, ...asked });
  assert.deepEqual(wallAddress({ asked, fixed: true }, true), { board: null, ...asked });
});

test('a wall counts the walk from home, and asks for the connections one can still reach from there (#438)', () => {
  const app = withoutComments(read('app.js'));
  const { selectionUrl } = vm.runInNewContext(`${part('function selectionUrl(', '\nasync function loadSelection(')}\n({ selectionUrl })`, { URLSearchParams, HOME: 9, now: () => 1000.7, placeAsked: ({ name }) => name, state: { lines: [] }, setNow: () => ({ change: 3, pace: 5, walk: 10 }), Math });
  const asked = (more) => new URLSearchParams(selectionUrl({ type: 'journeys', start: { name: 'a' }, goal: { name: 'b' }, ...more }).split('?')[1]).get('since');
  assert.deepEqual([asked(), asked({ since: 5000 })], ['1500', '5000']);
  assert.match(app, /const HOME = ASKED\?\.settings\.home \?\? null;/);
  assert.match(app, /function fromHere\(selection\) \{\s*const \{ data \} = selection;\s*if \(HOME && data && selection\.type === 'journeys'\) return fromHomeOnce\(data\);/);
  // (asked for with each frame of the map: the same as long as the answer is)
  const { fromHomeOnce } = vm.runInNewContext(`${part('let homeward = ', '\n/**')}\n({ fromHomeOnce })`, { HOME: 9, state: { walk: 10 }, fromHome: (data, minutes, longest) => ({ ...data, home: minutes, longest }) });
  const data = { connections: [] };
  assert.equal(fromHomeOnce(data), fromHomeOnce(data));
  assert.deepEqual([fromHomeOnce(data).home, fromHomeOnce(data).longest], [9, 10]);
  assert.notEqual(fromHomeOnce({ ...data }), fromHomeOnce(data));
});

/** Runs what gives a wall whose address is not open the board that has (#438): its share there, its further stops and its lines. */
function wallUnopened(board = 70) {
  const page = { boards: [], said: null, head: null, retry: null, asked: [], lost: null, timers: [], board: null };
  const context = {
    FIXED: true, GONE_ASK_MS: 300_000, goneTimer: null, panelTimer: null, state: { selection: {}, extra: [], lines: [], board: 30, moves: 0 }, location: { search: '?lines=tram-4' }, URLSearchParams,
    readBoard: () => board, readStops: (search, path) => [`beside ${path}`], readChoice: (value) => value?.split(',') ?? [], setBoard: (share, written) => { page.boards.push([share, written]); context.state.board = share; },
    setTimeout: (run, ms) => { page.timers.push(ms); page.wait = run; return 1; }, clearTimeout() {}, here: () => 'stop/a/to/b', heldAt: () => null, restoreHeld() {}, pickedQuery: () => '', pickedChanged() {}, closeChoice() {}, closeLeave() {}, askDraw() {}, shareable() {}, showAddress() {}, focusRetry() {},
    openAddress: async (loaded) => { page.asked.push(loaded); return page.answers?.shift() ?? true; }, markLost: (lost) => { page.lost = lost; }, heldHead: () => 'head', lostLoad: (head, retry) => { page.said = [head]; page.retry = { dataset: {}, click: retry }; },
    fillPanel: (head, ...body) => { page.head = head; page.said = body; }, boardMessage: (text) => text, boardCreditsNode: () => 'credits', el: (tag, { text }) => text, t: (key) => key, $: () => ({}), CSS: { escape: String }, console: { warn() {} },
    panel: { hidden: true }, panelBody: { querySelector: () => page.retry },
  };
  const parts = [part('function boardOfWall(', '\n/**'), part('function goneOnWall(', '\n/**'), part('function addressLost(', '\n/**'), part('function openPending(', '\n// (the connection back')];
  return Object.assign(page, vm.runInNewContext(`${parts.join('\n')}\n({ goneOnWall, addressLost, openPending })`, context), { state: context.state, panel: context.panel, context });
}

test('a wall keeps its board while the connection is lost before its address is open, or once its stop was gone, and opens it once it is back (#438)', async () => {
  const wall = wallUnopened();
  assert.equal(wall.addressLost('stop/a/to/b', true), true);
  // (its share, its further stops and its lines stay in the address, which the map writes anew as it takes the room it has)
  assert.deepEqual([wall.boards, wall.state.board, [...wall.state.extra], [...wall.state.lines]], [[[70, false]], 70, ['beside a/to/b'], ['tram-4']]);
  // (said in the place of its rows, without a button, as nobody stands there to press it)
  assert.deepEqual([[...wall.head], wall.said, wall.retry, wall.panel.hidden, wall.lost, wall.state.selection], [[], ['panel.loadFailed', 'credits'], null, false, true, null]);
  assert.deepEqual({ ...wall.state.addressPending }, { loaded: true });
  // (lost again, as it tries: as it is)
  wall.addressLost('stop/a/to/b', true);
  assert.equal(wall.boards.length, 1);
  wall.openPending();
  assert.deepEqual([wall.asked, wall.state.addressPending], [[true], false]);
  // (the server without its timetable just then: asked again with the next answer of the map, as at the start)
  wall.state.addressOpened = true;
  wall.answers = [false];
  wall.state.addressPending = { loaded: true };
  wall.openPending();
  await new Promise((done) => setImmediate(done));
  assert.equal(wall.state.addressOpened, false);
  // (gone, then lost: the same board)
  const gone = wallUnopened();
  gone.goneOnWall('stop/a/to/b', 'gone');
  gone.addressLost('stop/a/to/b', true);
  assert.deepEqual([gone.boards, gone.said[0]], [[[70, false]], 'panel.loadFailed']);
  // (a wall that shows the map alone, and a page that is none: the button, and no board)
  const map = wallUnopened(null);
  map.addressLost('stop/a/to/b', true);
  assert.deepEqual([map.boards, map.state.board, [...map.state.extra], map.said, map.retry.dataset.address], [[[null, false]], null, [], ['head'], 'stop/a/to/b']);
  const page = wallUnopened();
  page.context.FIXED = false;
  page.addressLost('stop/a/to/b');
  assert.deepEqual([page.boards, page.state.board, [...page.state.extra], page.said, page.retry.dataset.address], [[[null, false]], null, [], ['head'], 'stop/a/to/b']);
});

test('a wall that comes on while the server does not answer says so on its board, and opens its address once it does (#438)', () => {
  const app = withoutComments(read('app.js'));
  const failed = /\} catch \(err\) \{\s*if \(seq !== pollSeq\) return;[\s\S]*?\n {2}\}\n/.exec(app)[0];
  assert.match(failed, /if \(FIXED && here\(\) && !state\.addressOpened && !state\.selection && readBoard\(location\.search\) !== null\) \{\s*state\.addressOpened = true;\s*addressLost\(here\(\), true\);\s*\}/);
});

test('a wall whose address says where its map is keeps that, also as its address is opened anew after hours (#438)', () => {
  const opened = (found, { loaded, fixed, viewAsked = true }) => {
    const page = { moved: 0, more: null };
    const context = {
      FIXED: fixed, state: { viewAsked, board: 70, selection: null }, location: { search: '' }, history: { state: null, replaceState() {} }, URL, document: { baseURI: 'https://example.org/' }, URLSearchParams, queryOf: () => '', readBoard: () => 70, readStops: () => [], readChoice: () => [], arrivalStep: () => ({}),
      setBoard() {}, showBoardPlaces: () => { page.moved += 1; }, map: { easeTo: () => { page.moved += 1; }, getZoom: () => 12 }, SEARCH_ZOOM: 14, stopOffset: () => [0, 0], visited: new Map(), selectLine() {}, whenAsked: () => null, whenOf: () => null, now: () => 0, select: (type, id, more) => { page.more = more; },
    };
    const { openFound } = vm.runInNewContext(`${part('function openFound(', '\n/**')}\n({ openFound })`, context);
    openFound({ path: 'stop/a', from: {}, to: {}, ...found }, 'stop/a', loaded);
    return [page.moved, page.more.fit ?? null, page.more.kept ?? null];
  };
  const kinds = [[{ type: 'journeys' }, [0, false, true], [1, true, false]], [{ type: 'station' }, [0, null, true], [1, null, false]], [{ type: 'trip' }, [0, false, null], [0, true, null]], [{ type: 'connection' }, [0, false, null], [0, true, null]]];
  for (const [found, stays, moves] of kinds) {
    for (const loaded of [true, false]) assert.deepEqual(opened(found, { loaded, fixed: true }), stays, `${found.type} ${loaded}`);
    assert.deepEqual(opened(found, { loaded: true, fixed: true, viewAsked: false }), moves, found.type);
    // (a display that is touched: what is opened in it by hand moves the map)
    assert.deepEqual(opened(found, { loaded: true, fixed: false }), stays, found.type);
    assert.deepEqual(opened(found, { loaded: false, fixed: false }), moves, found.type);
  }
});

test('a stop that is not in the timetable: a wall says so on its board and asks for it again every five minutes (#438)', async () => {
  const app = withoutComments(read('app.js'));
  const page = { asked: 0, timers: [], board: null, said: null };
  const context = {
    GONE_ASK_MS: 300_000, goneTimer: null, state: { selection: null, extra: [], board: null }, boardOfWall: () => { context.setBoard(70, false); context.state.extra = ['more']; return 70; }, setBoard: (share, written) => { page.board = [share, written]; context.state.board = share; },
    setTimeout: (run, ms) => { page.timers.push(ms); page.wait = run; return 1; }, clearTimeout() {}, openAddress: async (loaded) => { page.asked += 1; assert.equal(loaded, true); const answer = page.answers.shift(); if (answer instanceof Error) throw answer; return answer; }, here: () => page.at ?? 'stop/a/to/b',
    fillPanel: (head, ...body) => { page.said = body; }, boardMessage: (text) => text, boardCreditsNode: () => 'credits', panel: {}, shareable() {},
  };
  const { goneOnWall } = vm.runInNewContext(`${part('function goneOnWall(', '\n/**')}\n({ goneOnWall })`, context);
  goneOnWall('stop/a/to/b', 'gone');
  // (the further stops of a board stay in the address too, for when they are back)
  assert.deepEqual([page.board, page.said, page.timers, context.panel.hidden, context.state.extra], [[70, false], ['gone', 'credits'], [300_000], false, ['more']]);
  // (the server has no timetable just then, or something fails: asked again after as long; and once it has answered no more by this)
  page.answers = [false, new Error('test'), true];
  for (const [asked, timers] of [[1, 2], [2, 3], [3, 3]]) {
    page.wait();
    await new Promise((done) => setImmediate(done));
    assert.deepEqual([page.asked, page.timers.length], [asked, timers]);
  }
  // (another address by then, or details open: not that one)
  page.at = 'stop/c';
  page.wait();
  delete page.at;
  context.state.selection = {};
  page.wait();
  assert.equal(page.asked, 3);
  assert.match(app, /if \(FIXED\) \{\s*goneOnWall\(path, gone\);\s*return;\s*\}/);
  assert.match(app, /const GONE_ASK_MS = 5 \* 60_000;/);
  // (as a new timetable comes while the wall runs: its connections, or a board, asked for by the address again, not by what the page holds of it)
  assert.match(app, /\} else if \(heldShown\(selection\) \|\| \(res\.status === 404 && \(selection\.type === 'journeys' \|\| state\.board !== null\)\)\) \{\s*if \(res\.status === 404\) \{\s*hideQuestion\(true\);\s*if \(selection\.type === 'journeys'\) visited\.delete\(selection\.path\);\s*state\.selection = null;\s*openAddress\(\);\s*return;/);
});

test('the ways of a list go clear of the map\'s buttons and its credits only where the cards leave room for that (#438)', () => {
  const put = ({ fits, board = null, below = null, strip = null, zooms = [] }) => {
    const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
    let how;
    const view = { clientWidth: 844, clientHeight: 390, getBoundingClientRect: () => box(0, 0, 844, 390), querySelector: () => ({ getBoundingClientRect: () => box(0, 350, 844, 40) }) };
    const context = { map: { getContainer: () => view, resize: () => assert.fail() }, viewSize: { x: 844, y: 390 }, state: { board }, mapButtonBoxes: () => [box(452, 200, 32, 150)], fitPoints: (points, more) => { how = more; },
      LINE_ZOOM: 15, zoomFor: (points, { padding, maxZoom }) => { zooms.push([padding, maxZoom]); return padding.top === 40 ? 11 : 12; },
      freeMap: () => ({ fits, below, strip, padding: { top: 40, bottom: 40, left: 40, right: 40 } }) };
    vm.runInNewContext(`${part('function fitClear(', '\n/**')}\nfitClear([], { duration: 0 });`, context);
    return JSON.parse(JSON.stringify(how));
  };
  assert.deepEqual(put({ fits: true }), { padding: { top: 40, bottom: 48, left: 40, right: 412 }, duration: 0 });
  // (a phone held sideways, with a card on either side: else they would go under the one across from the buttons)
  assert.deepEqual(put({ fits: false }), { padding: { top: 40, bottom: 40, left: 40, right: 40 }, duration: 0 });
  assert.equal(put({ fits: false, board: 50 }).padding.right, 412);
  // (above a sheet that is high for a list that is about its end they are whole in the strip it leaves, #470)
  assert.deepEqual(put({ fits: false, strip: { top: 89, bottom: 220, left: 24, right: 24 } }).padding, { top: 89, bottom: 220, left: 24, right: 412 });
  // (beside the header card or below it, whichever shows them larger: a trip from west to east was tiny in the strip beside it)
  const below = { top: 240, bottom: 40, left: 40, right: 40 };
  const zooms = [];
  assert.deepEqual(put({ fits: true, below, zooms }).padding, { top: 240, bottom: 48, left: 40, right: 412 });
  // (clear of the buttons and the credits in either)
  assert.deepEqual(JSON.parse(JSON.stringify(zooms)), [[{ top: 40, bottom: 48, left: 40, right: 412 }, 15], [{ top: 240, bottom: 48, left: 40, right: 412 }, 15]]);
  assert.equal(put({ fits: true, below: { ...below, top: 40, left: 50 } }).padding.left, 40);
});

test('what lies past the header card or below it is in sight on the free map (#438)', () => {
  const [beside, below] = [{ top: 40, bottom: 40, left: 400, right: 40 }, { top: 240, bottom: 40, left: 40, right: 40 }];
  const seen = (points, free) => vm.runInNewContext(`${part('function inSight(', '\n/**')}\ninSight`, { map: { project: ([x, y]) => ({ x, y }) }, viewSize: { x: 900, y: 800 }, freeMap: () => free })(points.flatMap(([x, y]) => [y, x]));
  const both = { padding: beside, below };
  assert.deepEqual([seen([[500, 100], [100, 500]], both), seen([[100, 100]], both), seen([[500, 100], [890, 500]], both)], [true, false, false]);
  assert.deepEqual([seen([[500, 100]], { padding: beside, below: null }), seen([[100, 500]], { padding: beside, below: null })], [true, false]);
  assert.deepEqual([[100, 200], [100, 500]].map((point) => seen([point], { padding: { top: 24, bottom: 24, left: 24, right: 24 }, below: null, strip: { top: 89, bottom: 560, left: 24, right: 24 } })), [true, false]);
  // (in a list as well as on a line: the padding itself is the one beside the card, where there is room)
  const app = withoutComments(read('app.js'));
  const free = part('function freeMap(', '\n/**');
  const room = ({ width, cardRight, cardBottom, narrow = false, sheet = null }) => {
    const $ = () => ({ getBoundingClientRect: () => ({ left: 12, right: cardRight, bottom: cardBottom }) });
    const context = { $, narrowScreen: { matches: narrow }, panel: { hidden: sheet === null, getBoundingClientRect: () => ({}), classList: { contains: () => sheet !== null }, style: { height: `${sheet}px` } }, state: { board: sheet === null ? 50 : null }, STRIP_PX: 44, viewSize: { x: width, y: 800 }, SHEET_MIDDLE: 0.5, rightToLeft: () => false, map: { getContainer: () => ({ getBoundingClientRect: () => ({ left: 0 }) }) }, parseFloat, Math };
    return JSON.parse(JSON.stringify(vm.runInNewContext(`${free}\nfreeMap();`, context)));
  };
  assert.deepEqual(room({ width: 900, cardRight: 400, cardBottom: 200 }), { padding: { top: 40, bottom: 40, left: 440, right: 40 }, fits: true, margin: 40, below: { top: 240, bottom: 40, left: 40, right: 40 } });
  assert.deepEqual(room({ width: 500, cardRight: 400, cardBottom: 200 }).padding, { top: 240, bottom: 40, left: 40, right: 40 });
  assert.equal(room({ width: 900, cardRight: 400, cardBottom: 700 }).below, null);
  assert.equal(room({ width: 390, cardRight: 380, cardBottom: 200, narrow: true }).below, null);
  // (what a high sheet leaves of the map is no free map, but a strip, as long as it is as high as a finger)
  const [half, high, top] = [420, 600, 660].map((sheet) => room({ width: 390, cardRight: 380, cardBottom: 60, narrow: true, sheet }));
  assert.deepEqual([half.fits, half.strip, high.fits, high.strip, top.strip], [true, undefined, false, { top: 84, bottom: 624, left: 24, right: 24 }, null]);
  assert.match(app, /const zoomFor = \(points, how\) => map\.cameraForBounds\(boundsOf\(points\), \{ bearing: map\.getBearing\(\), \.\.\.how \}\)\?\.zoom \?\? 0;/);
});

test('both ends of the connections come into view on the map as large as it is beside the board (#438)', () => {
  // (the map takes its new size a moment after the board has opened: fitted before that, on a phone neither end was in view)
  const show = /function fitClear\(points, how\) \{[\s\S]*?\n\}/.exec(withoutComments(read('app.js')))[0];
  assert.match(read('app.js'), /const showBoardPlaces = \(places\) => fitClear\(places\.flatMap\(\(\{ lat, lon \}\) => \[lat, lon\]\), \{ maxZoom: SEARCH_ZOOM, duration: 0 \}\);/);
  assert.match(show, /clientWidth !== viewSize\.x \|\| \w+\.clientHeight !== viewSize\.y\) map\.resize\(\);[\s\S]*freeMap\(\)[\s\S]*fitPoints\(/);
  // (nor under the map's own buttons, whichever way the page reads)
  assert.match(show, /mapButtonBoxes\(\)[\s\S]*right: [^\n]*Math\.max\(room\.right, buttons\)[\s\S]*fitPoints\(points, \{ \.\.\.how, padding: [^\n]*\}\);/);
  // (right to left the board is on the left of the map, and the card's edges are the screen's: counted from where the map begins)
  assert.match(/function freeMap\(sheetHeight\) \{[\s\S]*?\n\}/.exec(withoutComments(read('app.js')))[0], /const pastCard = \(mirrored \? viewSize\.x - \(card\.left - begins\) : card\.right - begins\) \+ margin;/);
});

test('a favourite stop is drawn however many kinds call there: a dot for each of seven, and of more those that have a place', () => {
  const drawn = (modes) => {
    const dots = [];
    const ctx = { fill(shape) { if (!shape) dots.push(this.fillStyle); }, stroke() {}, beginPath() {}, arc(x, y) { assert.ok(Number.isFinite(x) && Number.isFinite(y)); } };
    vm.runInNewContext(`${part('function drawHeartStop(', 'const HEART = ')}drawHeartStop(0, 0, modes, false);`, { ctx, modes, MODES, heartMark, heartShape: () => ({}), colors: { mode: Object.fromEntries(MODES.map((mode) => [mode, mode])) }, Math });
    return dots;
  };
  const berlin = ['subway', 'tram', 'bus', 'suburban', 'regional', 'longdistance', 'coach'];
  assert.deepEqual(drawn(berlin), berlin);
  assert.equal(drawn(MODES).length, 7);
  assert.deepEqual(drawn([]), []);
});

test('the arrow at the end of the row of chips goes where the row ends, also where the browser rounds its widths apart', () => {
  // (clientWidth, scrollWidth and scrollLeft as Chromium gives them for a row at its very end, at 2.625, 2.8125 and 3 pixels of the screen to one of the page)
  const ends = [[366, 1236, 868.952392578125], [363, 1236, 872], [366, 1235, 867.9111328125], [396, 1240, 844], [360, 1236, 876.6666870117188]];
  const at = (clientWidth, scrollWidth, scrollLeft) => {
    const node = () => ({ hidden: null, addEventListener() {} });
    const [row, back, on] = [{ ...node(), clientWidth, scrollWidth, scrollLeft, children: [] }, node(), node()];
    vm.runInNewContext(`${part('function watchChipRow(', 'function buildControls(')}watchChipRow(row, back, on);`, { row, back, on, Math, swipeFromArrow() {}, ResizeObserver: class { observe() {} } });
    return { back: !back.hidden, on: !on.hidden };
  };
  for (const [width, whole, end] of ends) {
    assert.deepEqual(at(width, whole, end), { back: true, on: false }, `${end} of ${whole - width}`);
    // (right to left a row scrolls below zero)
    assert.deepEqual(at(width, whole, -end), { back: true, on: false });
    assert.deepEqual(at(width, whole, 0), { back: false, on: true });
    assert.deepEqual(at(width, whole, end - 12), { back: true, on: true });
  }
  // a row that fits has neither
  assert.deepEqual(at(700, 700, 0), { back: false, on: false });
});

/**
 * The sheet with what connections are searched with (#457), with a page around
 * it that only keeps count: its chips as the server sent them, a list of
 * connections open or other details, opened from there or from the settings.
 */
function travelSheet({ kept = null, sent = MODES, kinds = null, type = 'journeys', settingsOpen = false, tune = true } = {}) {
  const page = { asked: 0, saved: null, drawn: 0, taken: 0, focused: null, said: '' };
  const element = (more = {}) => ({
    hidden: false, handlers: {}, attributes: {}, textContent: '', addEventListener(kind, run) { this.handlers[kind] = run; }, setAttribute(name, value) { this.attributes[name] = String(value); },
    focus() { page.focused = this.name; }, scrollIntoView() { page.inSight = this.name; }, ...more,
  });
  const chips = MODES.map((kind) => element({ name: kind, dataset: { mode: kind }, hidden: !sent.includes(kind), closest: () => row }));
  const row = element({ name: 'travel-modes' });
  const body = { scrollTop: 90 };
  const dialog = element({ name: 'travel', open: false, showModal() { this.open = true; }, close() { this.open = false; this.handlers.close(); }, querySelector: () => body });
  const nodes = { travel: dialog, 'travel-modes': row, ...Object.fromEntries(['travel-open', 'travel-said', 'travel-least', 'travel-close'].map((name) => [name, element({ name, hidden: name === 'travel-least' })])) };
  const state = { kinds, without: [], selection: { type, data: {} } };
  const context = {
    $: (id) => nodes[id], MODES, state, Map, Array, String, document: { querySelectorAll: () => chips, activeElement: null }, loadSetting: () => kept, saveSetting: (name, value) => { page.saved = [name, ...value]; },
    closesByClick: (one, button) => { button.handlers.click = () => one.close(); }, takeChange: () => { page.taken += 1; }, askNow: () => { page.now = true; }, askAfresh: () => { page.asked += 1; },
    ofJourney: (selection) => ['journeys', 'connection'].includes(selection?.type), showSelection: () => { page.drawn += 1; }, settings: { hidden: !settingsOpen }, t: (key) => key,
    // (a link that is gone, as all is as usual again; the button that always opens it, on a list alone)
    panel: { hidden: type === null, contains: () => false, querySelector: (which) => (which === '[data-focus="tune"]' && tune ? element({ name: 'tune' }) : null), focus: () => { page.focused = 'panel'; } }, panelHead: { querySelector: () => (tune ? element({ name: 'tune' }) : null) },
  };
  const made = vm.runInNewContext(`${part('// ---------- what connections are searched with (#457)', '// The minutes a rider wants at a stop to change (#428)')}\n({ openTravel, leftOut, setWithout })`, context);
  return Object.assign(page, {
    // (an array of the page's own is another one than the test's)
    openTravel: made.openTravel, all: () => made.setWithout([]), leftOut: () => [...made.leftOut()], dialog, state, row: () => row, least: () => !nodes['travel-least'].hidden, heard: () => nodes['travel-said'].textContent, press: (id) => nodes[id].handlers.click({ detail: 1 }),
    tap: (kind) => chips.find((chip) => chip.dataset.mode === kind).handlers.click({}), chip: (kind) => chips.find((chip) => chip.dataset.mode === kind),
    // (the chips that are there, those left out in brackets)
    shows: () => chips.filter((chip) => !chip.hidden).map((chip) => (chip.attributes['aria-pressed'] === 'true' ? chip.dataset.mode : `(${chip.dataset.mode})`)).join(' '),
  });
}

test('the sheet for connections has a chip for each kind of transport, as the card has them (#457)', () => {
  const html = read('index.html');
  const sheet = /<dialog class="dialog" id="travel" [\s\S]*?<\/dialog>/.exec(html)[0];
  const chips = [...sheet.matchAll(/<button type="button" class="chip" data-mode="(\w+)" aria-pressed="true"( hidden)?><span class="swatch"><\/span><span class="name" data-i18n="mode\.(\w+)">/g)];
  assert.deepEqual(chips.map(([, mode, , text]) => [mode, text]), MODES.map((mode) => [mode, mode]));
  // (the filter of the map finds its own alone, by the row they are in)
  assert.equal(sheet.match(/class="chip"/g).length, MODES.length);
  const app = withoutComments(read('app.js'));
  assert.doesNotMatch(app, /document\.querySelectorAll\('\.chip/);
  // (it is a sheet as the one for the time is: with a handle on a phone, and none of the others opens over it)
  assert.match(app, /\[travelDialog, \$\('travel-handle'\), \$\('travel-title'\)\]/);
  assert.equal(app.match(/choiceDialog\.open \|\| leaveDialog\.open \|\| travelDialog\.open/g).length, 4);
});

test('a kind of transport is left out and taken back by its chip, kept in the browser and asked for anew; the last one stays on and says why (#457)', () => {
  const page = travelSheet({ sent: ['tram', 'bus', 'coach'] });
  assert.equal(page.shows(), 'tram bus coach');
  page.tap('coach');
  assert.deepEqual([page.shows(), page.saved, page.asked, page.leftOut()], ['tram bus (coach)', ['without', 'coach'], 1, ['coach']]);
  page.tap('tram');
  assert.deepEqual([page.shows(), page.saved, page.least()], ['(tram) bus (coach)', ['without', 'tram', 'coach'], false]);
  page.tap('bus');
  assert.deepEqual([page.shows(), page.saved, page.asked, page.least(), page.heard()], ['(tram) bus (coach)', ['without', 'tram', 'coach'], 2, true, 'travel.least']);
  // (once another is on there is no more to say)
  page.tap('coach');
  assert.deepEqual([page.shows(), page.least(), page.heard()], ['(tram) bus coach', false, '']);
  // (other details are not of connections: nothing to ask for)
  const stop = travelSheet({ type: 'station', settingsOpen: true });
  stop.tap('coach');
  assert.deepEqual([stop.saved, stop.asked], [['without', 'coach'], 0]);
});

test('what is left out counts among the kinds the timetable has, and never for all of them; the others are kept for one that has them (#457)', () => {
  // (as the server answers later, over what the page came with)
  const page = travelSheet({ kept: ['bus', 'ferry', 'coach', 'nonsense'], kinds: ['tram', 'bus', 'coach'] });
  assert.deepEqual([page.shows(), page.leftOut()], ['tram (bus) (coach)', ['bus', 'coach']]);
  page.tap('bus');
  assert.deepEqual([page.shows(), page.saved], ['tram bus (coach)', ['without', 'coach', 'ferry']]);
  // (also by the button that searches with all of them, where nothing was found)
  page.all();
  assert.deepEqual([page.shows(), page.saved], ['tram bus coach', ['without', 'ferry']]);
  // (a timetable of buses alone, for one who leaves buses out: it is searched with them, and there is nothing to choose)
  const buses = travelSheet({ kept: ['bus'], sent: ['bus'] });
  assert.deepEqual([buses.leftOut(), buses.row().hidden, page.row().hidden], [[], true, false]);
  // (whatever was kept)
  for (const kept of [null, 'bus', { bus: 1 }, 7]) assert.deepEqual(travelSheet({ kept }).leftOut(), [], String(kept));
});

test('as the sheet closes, a figure typed counts, the list is asked for at once and said, and the focus goes back to what opened it (#457)', () => {
  const page = travelSheet();
  page.openTravel('tune', { detail: 0 });
  assert.deepEqual([page.dialog.open, page.focused], [true, null]);
  page.press('travel-close');
  assert.deepEqual([page.dialog.open, page.taken, page.now, page.drawn, page.focused], [false, 1, true, 1, 'tune']);
  // (from the link above the list, at its row: a finger gets the row, the keyboard and a mouse the field; the link is gone as nothing is left out any more)
  const touch = travelSheet();
  touch.openTravel('without', { detail: 1, pointerType: 'touch' }, touch.chip('coach'));
  assert.deepEqual([touch.focused, touch.inSight], ['travel-modes', 'travel-modes']);
  touch.press('travel-close');
  assert.equal(touch.focused, 'tune');
  const mouse = travelSheet();
  mouse.openTravel('without', { detail: 1, pointerType: 'mouse' }, mouse.chip('coach'));
  assert.equal(mouse.focused, 'coach');
  // (over the settings, and back to them; with a stop open its departures are not drawn anew)
  const card = travelSheet({ settingsOpen: true, type: 'station' });
  card.press('travel-open');
  assert.equal(card.dialog.open, true);
  card.press('travel-close');
  assert.deepEqual([card.focused, card.drawn], ['travel-open', 0]);
  // (from the list by the keyboard, which left the settings open: back to the list)
  const both = travelSheet({ settingsOpen: true });
  both.openTravel('tune', { detail: 0 });
  both.press('travel-close');
  assert.equal(both.focused, 'tune');
  // (details without the button: at least into them)
  const arrival = travelSheet({ type: 'station', tune: false });
  arrival.openTravel('least', { detail: 0 });
  arrival.press('travel-close');
  assert.equal(arrival.focused, 'panel');
});

test('connections are asked for again once the sheet closes, not with each thing set in it (#457)', () => {
  const page = { loads: 0, timers: 0, said: 'S1. Ab 18:04' };
  const context = { say: (text) => { page.said = text; }, lostSince: () => page.lost ?? null, state: { selection: { type: 'journeys', data: {} } }, ofJourney: () => true, travelDialog: { open: true }, showSelection() {}, showHeadOf() {}, loadSelection: () => { page.loads += 1; }, ASK_MS: 300, setTimeout: () => { page.timers += 1; }, clearTimeout() {} };
  const { askAfresh, askNow } = vm.runInNewContext(`let askTimer = null;\nlet askWaits = null;\n${part('function askAfresh(', '\n/** Takes the figure')}\n({ askAfresh, askNow })`, context);
  askAfresh();
  askAfresh();
  assert.deepEqual([page.loads, page.timers], [0, 0]);
  // (and a screen reader hears the list as it comes, renderJourneys, also where it begins with the same connection: a line is said only as it changes)
  assert.deepEqual([context.state.selection.unheard, page.said], [true, '']);
  // (that the connection is lost is not said again)
  page.said = page.lost = 'Seit 13:37 keine Verbindung';
  askAfresh();
  assert.equal(page.said, page.lost);
  askNow();
  assert.deepEqual([page.loads, page.timers], [1, 0]);
});

test('nor are they for their refresh of every minute, or as the page is looked at again, once something is set in the open sheet (#457)', () => {
  // (loadSelection up to where it begins to ask)
  const begins = (askWaits, open) => {
    const selection = { type: 'journeys' };
    const page = { asks: false };
    vm.runInNewContext(`${part('async function loadSelection(', '\n  first ||= !selection.loaded;')}\n  page.asks = true;\n}\nloadSelection();`, { state: { selection }, passWhen() {}, askWaits: askWaits && askWaits(selection), travelDialog: { open }, page });
    return page.asks;
  };
  assert.equal(begins((selection) => ({ selection }), true), false);
  // (nothing set yet; other details, opened under the sheet by the way back; the sheet closed)
  assert.equal(begins(null, true), true);
  assert.equal(begins(() => ({ selection: { type: 'station' } }), true), true);
  assert.equal(begins((selection) => ({ selection }), false), true);
});

test('a dialog that a finger drags down by its heading does not scroll there instead (#457)', () => {
  const dragged = [...withoutComments(read('app.js')).matchAll(/\[\w+Dialog, \$\('([\w-]+)'\), \$\('([\w-]+)'\)\]/g)].map(([, , title]) => title);
  assert.ok(dragged.includes('travel-title') && dragged.length > 4, dragged.join());
  const still = /\n {2}\.handle, #panel-head,[^{]*\{ touch-action: none; \}/.exec(read('style.css'))[0];
  for (const title of dragged) assert.ok(still.includes(`#${title}`), title);
});

test('a display with its controls keeps in its address what connections are searched with, as set since (#457)', () => {
  const kept = (ASKED, display, key, value) => {
    const page = { address: 0, stored: null };
    vm.runInNewContext(`${part('function saveSetting(', '\n// The favourites (#245')}\nsaveSetting(key, value);`, { ASKED, state: { display }, key, value, writeAddress: () => { page.address += 1; }, localStorage: { setItem: (...what) => { page.stored = what; } } });
    return page;
  };
  const ASKED = { settings: { change: 5, without: ['coach'], home: 9 } };
  assert.deepEqual(kept(ASKED, true, 'without', ['coach', 'ferry']), { address: 1, stored: null });
  assert.deepEqual(kept(ASKED, true, 'change', 4), { address: 1, stored: null });
  assert.deepEqual(ASKED.settings, { change: 4, without: ['coach', 'ferry'], home: 9 });
  assert.deepEqual(kept(null, false, 'change', 4), { address: 0, stored: ['netnou.change', '4'] });
});

test('the clock of a board is chosen in the settings only while a board is open; what connections are searched with is behind a row of its own there (#457)', () => {
  const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
  const card = html.slice(html.indexOf('id="settings"'), html.indexOf('id="wall-start"'));
  assert.match(card, /<div class="setting" id="clock-setting" role="group" aria-labelledby="clock-label" hidden>/);
  assert.match(withoutComments(read('app.js')), /if \(open\) \$\('clock-setting'\)\.hidden = state\.board === null;/);
  assert.match(card, /<button type="button" class="language-open" id="travel-open" aria-haspopup="dialog">\s*<span class="language-names"><span data-i18n="where\.what">Connections<\/span><span class="about" data-i18n="travel\.about">Transport, changes, walks<\/span><\/span>/);
  assert.doesNotMatch(card, /change-label|pace-label|longest-label/);
});

test('an answer in the smallest form gives each dot its way, with the stops and turns between', () => {
  const app = read('app.js');
  const from = app.indexOf('function fromColumns(');
  const fromColumns = vm.runInNewContext(`${app.slice(from, app.indexOf('\n}\n', from) + 2)}\nfromColumns;`);
  // a train that goes straight on, and a bus that stands at a stop from second 18.5 to 48.5 and turns off there
  const now = 1_791_148_705;
  const straight = [now, 49.45362, 11.0696, now + 60, 49.45331, 11.06972];
  const stopping = [now, 49.4, 11, now + 18.5, 49.402, 10.997, now + 48.5, 49.402, 10.997, now + 60, 49.401, 10.995];
  const ways = [straight, stopping].map(packed);
  assert.deepEqual(ways, [{ at: [4945362, 1106960, -31, 12], between: null }, { at: [4940000, 1100000, 100, -500], between: [18.5, 200, -300, 48.5, 200, -300] }]);
  const vehicles = fromColumns({ now, ahead: 60, vehicles: { id: ['a', 'b'], line: ['U1', '36'], mode: ['subway', 'bus'], delay: [120, null], unit: [null, 'x'], at: ways.flatMap(({ at }) => at), between: ways.map(({ between }) => between) } });
  // (compared as text: they come from another context)
  assert.equal(JSON.stringify(vehicles), JSON.stringify([
    { id: 'a', line: 'U1', mode: 'subway', delay: 120, unit: undefined, knots: straight },
    { id: 'b', line: '36', mode: 'bus', delay: null, unit: 'x', knots: stopping },
  ]));
});
