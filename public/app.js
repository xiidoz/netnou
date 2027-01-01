// The server has no vehicle positions – the GTFS-Realtime feed only carries
// delays. For every vehicle it sends "knots": (time, lat, lon) along its route
// for the next minute or two, already shifted by the current delay. This
// script animates each vehicle along its knots and draws everything onto one
// canvas.
//
// No text for visitors is written out here: it comes from locales/ through t()
// (see i18n.js). Of what the server sends only data is shown – the names of
// lines, stops and operators, and the notes of the feed.

import { parseAddress, placeAsked, stopPathAt, wordsOf } from './address.js';
import { APP_NAME, browserLanguage, chooseLanguage, commaOf, dayHalves, dayOf, dayStartOf, epochOf, fieldName, formatDayAhead, formatDayDate, formatDayNear, formatHour, formatKm, formatList, formatMonth, formatMonthName, formatMonthYear, formatNight, formatNumber, formatTime, formatWeekday, formatWhen, formatWholeDate, fromAddress, isolatedEach, keepLanguage, LANGUAGES, languageToOffer, loadLanguage, localOf, nightOf, pageTexts, primaryCode, READMES, rightToLeft, sentInAnother, setTimeZone, storageWorks, storedLanguage, t, textDirection, textsOf, towards, translatePage, weekStart, withoutIsolates, withPlainMarks } from './i18n.js';
import { languageFound, languageOrder, nameAlone, nameIn, secondName } from './languages.js';
import { FAVOURITE_NAME_ZOOM, HEART_MIDDLE, NAME_HEIGHT, PLACES_ZOOM, RAIL_MODES, heartMark, joiningLines, mergePlaces, namePrecedence, namedAt, placeNames, stopMark, townToShow, townsAlong, withoutStyleStops } from './stops.js';
import { favouritesFrom, isFavourite, lineFavourite, metres, routeFavourite, sameStop, stopFavourite, stopNamedAt, withChoice, withFavourite } from './favourites.js';
import { askedAnew, foundIn, isSaved, keptOn, namesMatch, onCard, refreshed, safariForgets, savedFound, savedFrom, savedItem, savedLine, savedLists, savedNext, SOON_S, stateOf, withSaved } from './saved.js';
import { digitsOf, glided, handOn, joinTime, numberText, numberTowards, numbersOn, pickedAt, readTyped, RINGS, splitTime, typedWhole } from './clock.js';
import { choiceValue, chosenWays, readChoice, shownKeys, toggled } from './choice.js';
import { dayInNight, dayMissing, dayTowards, firstArrive, firstLeave, isOver, leaveAt, leaveDays, leaveMonths, leaveOn, leaveWeeks, monthTowards, readWhen, whenOf, whenWritten } from './leave.js';
import { HELD, heldArea, heldDetails, heldLast, heldPaths, holdArea, holdDetails, holdLast } from './held.js';
import { appendConnections, busyText, comingRides, estimated, connectionArrives, connectionHead, connectionInShort, connectionKey, connectionMessage, connectionLeaves, connectionOver, connectionsShown, connectionTimeline, boardShown, connectionTitle as connectionTitleOf, connectionWay, fromHome, fromPlace, givenLive, homeStart, outOfReach, ridesAsked, startFrom, tripsAsked, underWay, VAGUE_M, walksAsked, waysShown, wholeList, wholeWay, journeyLists, journeysBoard, journeysBoardHead, journeysHead, keepMissed, mergeConnections, prependConnections, renewConnections, renewEarlier, whereBand, whereKeys, CHANGE_DEFAULT, CHANGE_MAX, CHANGE_MIN, readChange, stepChange, kmMinutes, PACE, paceOf, PACES, stepPace, reachOf, WALK, walkOf, WALKS, DELAY_MAJOR_S, DELAY_MINOR_S, DELAY_SEVERE_S, LINE_CANVAS_PX, LIVE_MAX_AGE_S, MINUTES_MAX, NOTE_CHARS, badge as badgeOf, badgeText, choiceChip as choiceChipOf, clockOf, delayCell as delayCellOf, delayClass, delayNode as delayNodeOf, delaySum as delaySumOf, unknownDelay as unknownDelayOf, delayFlag, delayText, departureLists, departureRow as departureRowOf, departuresShown, heldDepartures, firstUp, leftFrom, lineLeftFrom, nextOfWay, departuresSub as departuresSubOf, leavesAt, lineBadge, kindInfo, lineHead, lineLists, listedText, lineSaid as lineSaidOf, lineStops, lineTimetable, leftAlready, GONE_S, whenBack, minutesNode as minutesNodeOf, placeByStops, pointsOf, twoKinds, vehicleSpot, VEHICLE_R, panelHead as panelHeadOf, stopHeading, stopRing, stopSaid, stopSign, stopToday, tallMark, tomorrowAt as tomorrowAtOf, untilText as untilTextOf, vehicleLabel, vehicleName, warningSign as warningSignOf, warns, toHtml, withItsTown } from './panel.js';
import { BOARD_MAX, BOARD_SHARE, BOARD_STOPS, boardBlocks, boardQuery, boardShare, canBeBoard, displayQuery, ledBy, queryOf, readBoard, readDisplay, readStops } from './display.js';
import { mdiAppleKeyboardShift, mdiArrowCollapse, mdiArrowExpand, mdiArrowRight, mdiBookmark, mdiBookmarkOutline, mdiCheck, mdiChevronLeft, mdiChevronRight, mdiCityVariantOutline, mdiCrosshairs, mdiFullscreen, mdiFullscreenExit, mdiHeart, mdiHeartOutline, mdiMagnify, mdiMinusCircleOutline, mdiNavigation, mdiPlus } from './vendor/material-design-icons/icons.js';
import { AttributionControl, MapLibreMap, NavigationControl } from './vendor/maplibre-gl/maplibre-gl.mjs';

// The modes, each with a chip where the timetable has it. Same ids as MODES in
// server/lib/timetable.js, the --mode-* colors in style.css and the mode.*
// texts in locales/.
const MODES = ['subway', 'tram', 'bus', 'suburban', 'regional', 'longdistance', 'coach', 'ferry', 'cable', 'other'];
// Later entries are drawn on top: trains over trams over buses, and what goes
// far over all of them.
const DRAW_ORDER = ['other', 'bus', 'ferry', 'cable', 'tram', 'subway', 'suburban', 'regional', 'coach', 'longdistance'];

// Display mode: the page without its controls, with what is shown in its
// address (see display.js for what an address says). ASKED is what the
// address the page was opened with asks for, if it asks for a display.
const ASKED = readDisplay(location.search, MODES);
const OPENED_AS_DISPLAY = ASKED !== null;
// Whether the page is the one the service worker keeps, served as the network failed (sw.js; see "a start without a connection").
const KEPT = Boolean(document.querySelector('meta[name="netnou-kept"]'));
// A screen on a wall that nobody operates: the map stands still, and the page looks after itself (startFixed).
const FIXED = ASKED?.fixed ?? false;
// The minutes from where that screen hangs to the stop its connections start from, or null (#438).
const HOME = ASKED?.settings.home ?? null;
const DISPLAY_LEAVE_MS = 6000; // how long the way out shows after a fixed display was touched
// A new version on the server (see "a new version"): how often a page in view
// asks for it, and how long nobody has to use the page before it loads itself again.
const VERSION_CHECK_MS = 5 * 60_000;
const IDLE_RELOAD_MS = 2 * 60_000;

// How departure times show, in every list of them (#81): the time of day,
// the minutes until it leaves, or both.
const TIMES = ['time', 'minutes', 'both'];
// (minutes count up to an hour, MINUTES_MAX in panel.js; a departure further off shows its time of day, #165)

const POLL_MS = 10_000;
const RETRY_LOADING_MS = 5000; // while the server has no timetable yet
const RETRY_NO_REALTIME_MS = 3000;
const QUICK_RETRIES = 5; // so often in a row; the realtime feed may also be down for hours
const PANEL_REFRESH_MS = 15_000;
// (the connections from a stop to another, #430: as often as the realtime feed is fetched unless set otherwise; each question
// is a search of the server, up to seconds across a country)
const JOURNEYS_REFRESH_MS = 60_000;
// (and where its search has too many questions already, after these, and then no more by itself, but for asksOn)
const BUSY_MS = [5000, 10_000, 20_000];
// A screen on a wall whose stop is not in the timetable: how often it asks for it again.
const GONE_ASK_MS = 5 * 60_000;
// How often a stop asks also for its departures after those it lists, which the page keeps for while its connection is
// lost (#364): not with every refresh, as they are many more.
const LATER_MS = 5 * 60_000;
// How soon after a stop's first answer it asks for them: the first comes without, so that a slow connection shows the
// stop as soon as before.
const LATER_FIRST_MS = 1000;
// How far ahead of an answer those reach, in s: the server's LATER_S. Beyond them, while the connection is lost, the page
// knows nothing of what leaves: "nicht in 24 h" is not said then (#375).
const LATER_S = 7200;
// How long an answer of the server may take: one that takes longer counts as
// not coming, as where the connection hangs without failing (see "a
// connection lost").
const ANSWER_MS = 20_000;
// While the connection fails, how long a question may wait for its answer to
// begin: one that hangs, as in a tunnel, does not hold up the next try, and an
// answer that has begun, on a slow connection, has ANSWER_MS (#365).
const TRY_MS = 8000;
// While it fails, how long after a try began the next one begins: the first
// three times, and then each time; each with a part of up to a fifth either
// way by chance, so that pages do not all ask at once after a restart of the
// server (#365).
const RETRY_MS = [2000, 4000, 8000, 10_000];
// How long the map's question waits for the open details' while the
// connection is lost: longer than from one of their tries to the next.
const DETAILS_FIRST_MS = 15_000;
// How long Back may wait for the answer about an address before the details
// of the one it left give way to a word that it loads.
const SLOW_MS = 1_000;

/**
 * A question to the server, which gives up after ANSWER_MS; while the
 * connection fails (failingNow), also where its answer has not begun after
 * TRY_MS.
 */
function askServer(url) {
  const asking = new AbortController();
  const giveUp = (ms) => setTimeout(() => asking.abort(new DOMException(`${ms} ms`, 'TimeoutError')), ms);
  const whole = giveUp(ANSWER_MS);
  const begun = failingNow() ? giveUp(TRY_MS) : null;
  const asked = fetch(url, { signal: asking.signal });
  asked.then(() => clearTimeout(begun), () => {
    clearTimeout(begun);
    clearTimeout(whole);
  });
  return asked;
}

/** Whether the connection is known to fail: the map's last question, or the open details', got no answer. */
function failingNow() {
  return connectionLost() || Boolean(state.selection?.failing);
}

/**
 * How long until the next try where one, begun at `begun`, failed, as the
 * `tries`-th in a row: RETRY_MS, from when it began, with its part by chance.
 */
function retryIn(begun, tries) {
  const step = RETRY_MS[Math.min(tries, RETRY_MS.length) - 1];
  return Math.max(0, begun + step * (0.8 + Math.random() * 0.4) - Date.now());
}
// How long after the last answer for the open details their delays are shown
// grey, as the last ones known and not current, in s (see "a connection lost").
const STALE_S = 120;
// How far apart a stop of the search's list and one the page holds may be to be the same: their places are the
// station's, rounded; a stop of the same name 300 m away is another (#299, #367).
const SAME_PLACE_M = 25;
const MOVE_SETTLE_MS = 150; // wait this long after the map was moved before reloading
const FRAME_MS = 80;
// Between two frames the vehicles move on by the time alone. Mostly that is
// less than the eye can tell: no frame is drawn before the fastest of those
// on the screen has moved half a pixel of the screen (STILL_PX on a screen
// of one pixel to the pixel of the page, a third of that on most phones) –
// on a phone as often as a frame can come where vehicles carry their lines,
// up to a second on a map of the whole country, where a frame draws
// thousands of markers. Not sooner than any could have moved half a pixel of
// the page (FASTEST_M_S, a train at full speed): never more often than that.
// And not later than QUIET_MAX_MS, so that one that sets off does so in time.
// A marker gliding to where it belongs stands there, as far as the eye is
// concerned, once it is nearer than that. See frame().
const FASTEST_M_S = 100;
const STILL_PX = 0.5;
const QUIET_MAX_MS = 1000;
const EASE_MS = 300;
const JUMP_DEG = 0.02; // a marker further off than this (1–2 km) jumps instead of gliding
// Share of the map section loaded beyond each of its edges.
const VEHICLE_MARGIN = 0.25;
const STATION_MARGIN = 0.5;
// Zoom levels are those of MapLibre, one less than the numbers in the address
// of a raster tile: at zoom 0 the world is 512 px wide, and any value in
// between two levels occurs.
const MIN_ZOOM = 5;
const MAX_ZOOM = 17;
// From LABEL_ZOOM vehicles carry their line and follow their route.
const LABEL_ZOOM = 12;
// The radius of a vehicle that carries its line, at LABEL_ZOOM, and of one that is a dot, below it.
const LABEL_R = 10;
const DOT_R = 4.5;
// Stations appear from STATION_ZOOM (rail only) and from ALL_STATIONS_ZOOM (all).
const STATION_ZOOM = 12;
const ALL_STATIONS_ZOOM = 14;
// A tap this near a stop opens it (#222): 28 px across, which a finger finds.
// Where it hits a vehicle as well, the vehicle wins (hitTest).
const STOP_HIT_PX = 14;
// A finger's tap this near a vehicle opens it, though it be smaller: a ring that gives way to any vehicle drawn
// there and to a stop (hitTest). A mouse and the crosshair keep to what is drawn.
const VEHICLE_RING_PX = 22;
// (and a finger's tap this far past either end of a stop's name, which is taken as 44 px high: hitTest)
const NAME_REACH_PX = 6;
// how far from a way of a list a mouse still points at it (wayHit); a finger as far as VEHICLE_RING_PX, and of those side
// by side, which it covers this much of at once, it takes the first
const WAY_REACH_PX = 8;
const FINGER_PX = 10;
// A press this soon after a tap on the map, from the tap's end, and this near it makes the two a double tap (or a tap
// and a drag) that zooms the map and leaves what is open as it is (#414): the time as phones give a second tap, and
// as computers give the second click of a double click; the reach as MapLibre's own for the two taps of one double tap.
const DOUBLE_TAP_MS = 300;
const DOUBLE_CLICK_MS = 500;
const DOUBLE_TAP_PX = 30;
// Delay classes in seconds (DELAY_*_S in panel.js); the legend is made from them. A delay belongs to
// the class of the whole minutes it is shown as: what reads "+2" is "from 2 min".
// Vehicles count as being at one place when their markers are at most
// NEAR_IN_PX apart: one would hide the other. Once they do, they go on doing
// so up to NEAR_OUT_PX, or two that are about NEAR_IN_PX apart would be
// together in one frame and apart in the next.
const NEAR_IN_PX = 4;
const NEAR_OUT_PX = 8;
const PLACE_R = 5; // the dot that marks such a place, under the bubble with the vehicles
// The ring around the chosen vehicle: how far its middle is from the edge of
// the marker, how wide it is, and how wide the white edge on either side of it.
const RING_GAP = 5;
const RING_WIDTH = 2.5;
const RING_EDGE = 1;
// How wide the way of what one rides is, of a trip, a line or a connection,
// and the line from a vehicle that is still to come to where one gets on with
// it (drawComing), which goes over from its street or its tracks to the way
// beside others (strands.js) over the last of these pixels.
const RIDE_PX = 4;
const COMING_PX = 2;
const COMING_EASE_PX = 40;
// The ring of a stop of the selected trip or line (routeRing): closer to its mark than that of an open stop. And the zoom from which its stops are shown.
const ROUTE_RING_GAP = 3;
const ROUTE_STOPS_ZOOM = 11;
// The details as a sheet on a narrow screen: the share of the screen it takes
// at its middle height (as .panel in style.css), how far a finger has to
// move to drag and not to tap, how far below its lowest height the sheet
// has to be let go of to close, and from what speed (px per ms) letting go of
// it is a flick.
const SHEET_MIDDLE = 0.48;
const SHEET_DRAG_PX = 6;
const SHEET_CLOSE_PX = 56;
const SHEET_FLICK = 0.3;
// The notes in the head of the details, which does not scroll. On a narrow
// screen, where the details are a sheet and every note is one line: how many
// lines there are for all notes, the page's own among them. On a wide one
// those of the feed have these lines at least and a share of the height the
// details have by themselves, and a note may have so many characters to
// stand there in full.
const NOTES_LINES = 4;
const NOTES_SHARE = 0.25;
// (and NOTE_CHARS in panel.js)

// Without any realtime data the page waits this long before it calls that an
// outage: the server may be fetching the feed for the first time, or again
// after a pause, and gives one fetch as long (FETCH_LIMIT_MS in
// server/lib/realtime-worker.js).
const REALTIME_GRACE_MS = 90_000;
// The visitor's own position: the first one brings the map in to LOCATE_ZOOM,
// and one that takes longer than LOCATE_TIMEOUT_MS to find counts as not found.
const LOCATE_ZOOM = 15;
const LOCATE_TIMEOUT_MS = 15_000;
const NOTE_MS = 6000; // a note on what the visitor just did goes away after this
// The search: how many towns, lines and stops it lists, the zoom a chosen stop
// brings the map in to, and how far in the map goes at most to show a line or
// a town.
const TOWN_LIMIT = 3;
const LINE_LIMIT = 3;
const SEARCH_LIMIT = 8;
const KEPT_LIMIT = 3; // of what the visitor has kept, connections and routes each, once something is typed
// The sign of a route in the search, drawn as the band of a list of
// connections has its ends: a ring, dots, a pin.
const ROUTE_SIGN = 'M12 0.9a3.7 3.7 0 0 0 0 7.4 3.7 3.7 0 0 0 0-7.4zM12 2.9a1.7 1.7 0 0 1 0 3.4 1.7 1.7 0 0 1 0-3.4zM11 9.6h2v2h-2zM11 12.6h2v2h-2zM12 15.6a3.4 3.4 0 0 0-3.4 3.4C8.6 21.2 12 24 12 24s3.4-2.8 3.4-5a3.4 3.4 0 0 0-3.4-3.4z';
const SEARCH_ZOOM = 16;
const LINE_ZOOM = 15;
const TOWN_ZOOM = 14;
const NORTH_SNAP_DEG = 10; // this close to north, the map turned by hand goes there as it is let go
const NORTH_ROOM_PX = 50; // how much higher the map's buttons stand with the one that turns it back to north on top of them
const NORTH_STAYS_MS = 1200; // how long the button that turns it back to north is there after a press on it
const TURN_KEY_DEG = 15; // how far a press of Shift and an arrow key turns it
const TURN_MS = 300; // and how long that takes
const COMPASS_SETTLE_S = 0.07; // the way a phone points is evened out over about this long: a hand and the sensor tremble
const DRIVEN_MPS = 2.5; // from this speed on (9 km/h) the visitor faces where they are going, whichever way the phone points
const DRIVEN_HOLD_MS = 60_000; // and so for as long after it, as while their bus waits at a stop
const WALKED_MPS = [0.5, 2]; // or until they walk: at a speed between these …
const WALKED_READINGS = 5; // … in as many positions in a row, of which there is one a second: a bus that brakes or sets off passes through them sooner
const FACING_LAG_S = 0.16; // how far the map that turns with the visitor is behind them
const DRIVEN_LAG_S = 0.6; // and in a vehicle, whose way comes once a second
const FACING_WAKE_DEG = 1.5; // less than that leaves it at rest: a hand that holds still
const FACING_STILL_MS = 700; // how long that lasts before it rests
const FACING_BREAK_MS = 4000; // turning on and on, it ends its move this often for what waits for that, as loading what came into view
const FACING_HINT_MS = 3500; // how long the line beside the button says that the map turns along
const FACING_CONE_PX = 44; // how far the cone at the visitor's position reaches
const CARDS_REST_MS = 150; // the header card and the details have come to rest once neither has changed its size for so long
const OWN_ROOM_PX = 30; // how far around that position what comes up over the map stays clear of it: its ring and a little
const EQUATOR_M = 40_075_017; // its length; what a pixel of the map stands for follows from it

const $ = (id) => document.getElementById(id);

// No 'style' attribute: the Content-Security-Policy (server/index.js) forbids
// inline styles. Set node.style.… instead.
function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'data') Object.assign(node.dataset, value);
    else if (key === 'onclick') node.addEventListener('click', value);
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

/**
 * Makes a tree of panel.js into elements of the page; an element of its own
 * may stand in it already. What is inside an svg is svg as well.
 */
function toDom(node, svg = false) {
  if (typeof node === 'string' || typeof node === 'number') return document.createTextNode(String(node));
  if (node instanceof Node) return node;
  const inSvg = svg || node.tag === 'svg';
  const out = inSvg ? document.createElementNS('http://www.w3.org/2000/svg', node.tag) : document.createElement(node.tag);
  for (const [key, value] of Object.entries(node.attrs)) if (value !== null && value !== undefined && value !== false) out.setAttribute(key, value === true ? '' : value);
  out.append(...node.children.map((child) => toDom(child, inSvg)));
  return out;
}

// (a screen that is touched: a finger needs more room than a mouse, style.css "room for a finger")
const touchScreen = matchMedia('(pointer: coarse)');

/**
 * What panel.js needs to draw: the texts, times of day and dates where the
 * area is, whole hours, days of the week and lists (#289), nights (#470), the clock, how
 * departure times show, and for the vehicles of a line as on the map,
 * whether delays come in and how the vehicles are coloured and flagged, and
 * whether the screen is touched, for how high the rows of a line are.
 */
function drawing() {
  return { t, lang: language, time: formatTime, day: dayOf, dayStart: dayStartOf, hour: formatHour, weekday: formatWeekday, dayAhead: formatDayAhead, dayNear: formatDayNear, dayDate: formatDayDate, night: nightOf, nightNear: formatNight, whenWas: formatWhen, list: formatList, now: now(), times: state.times, touch: touchScreen.matches, live: delaysLive(), stale: staleness() === 1, colorBy: state.colorBy, flags: state.flags, moving: true, favourite: favouriteStop, chosen: (stop) => stop.id === state.selection?.fromStop?.id, lost: heldShown(), laterKnown: !heldShown() || !(now() - shownAt(state.selection) > LATER_S), staleS: STALE_S };
}

// The icons on the page's own buttons are from Material Design Icons
// (vendor/material-design-icons), each the shape of one icon in a box of 24 by
// 24; style.css gives it its size and its colour. Shapes and not characters:
// where a character sits in its box is up to the font, and the font is the
// device's. Those of index.html are in the page as it comes: the server draws
// them where data-icon asks for one, as this does for what the script builds
// (iconSvg in server/lib/page.js).
function icon(shape) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  // (what it is on says what it is for)
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', shape);
  svg.append(path);
  return svg;
}

// What is stored may be anything – written by another version of the page or
// by hand – so whoever reads a setting checks its shape.
function loadSetting(key, fallback) {
  // (a page opened as a display has its settings from the address)
  if (ASKED) return ASKED.settings[key] ?? fallback;
  try {
    return JSON.parse(localStorage.getItem(`netnou.${key}`)) ?? fallback;
  } catch {
    return fallback;
  }
}

function saveSetting(key, value) {
  // (a display keeps what is set in its address, see writeAddress; what its connections are searched with goes from there into it again)
  if (state.display) {
    if (ASKED) ASKED.settings[key] = value;
    writeAddress();
    return;
  }
  try {
    localStorage.setItem(`netnou.${key}`, JSON.stringify(value));
  } catch {
    // private mode or blocked storage: the setting just does not persist
  }
}

// The favourites (#245, favourites.js) are kept in the browser beside the
// settings, but are none of them: the address of a display does not carry
// them, and the page reads them whatever it was opened as.
const FAVOURITES_KEY = 'netnou.favourites';
let favourites = (() => {
  try {
    return favouritesFrom(JSON.parse(localStorage.getItem(FAVOURITES_KEY)));
  } catch {
    return favouritesFrom(null);
  }
})();

function keepFavourites() {
  try {
    localStorage.setItem(FAVOURITES_KEY, JSON.stringify(favourites));
  } catch {
    // private mode or blocked storage: they last as long as the page
  }
}

// The planned connections (#476, saved.js) are kept beside them. The page
// writes them by itself as well, with what it learns of their delays: so they
// are read again before each change, for what another tab has kept meanwhile.
const SAVED_KEY = 'netnou.connections';
let saved = storedSaved() ?? [];

/** The planned connections as they are stored; null where nothing can be read. */
function storedSaved() {
  try {
    return savedFrom(JSON.parse(localStorage.getItem(SAVED_KEY)));
  } catch {
    return null;
  }
}

/** Changes the planned connections and stores them: change(those kept) => those to keep. */
let savedUnwritten = false; // whether the browser would not store them last: what it has is not read again then
function keepSaved(change) {
  saved = change((savedUnwritten ? null : storedSaved()) ?? saved);
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(saved));
    savedUnwritten = false;
  } catch {
    savedUnwritten = true; // private mode, blocked or full storage: they last as long as the page
  }
  showSaved();
}

// The texts come first: the map takes those of its controls when it is created.
// (The page came in its own language, which is the visitor's in most cases:
// then this changes nothing in it.)
const language = await loadLanguage();
translatePage();
// (right to left, what is typed into a search goes by its own letters, for the caret and the selection too)
if (textDirection(language) === 'rtl') for (const field of ['search-field', 'languages-search']) document.getElementById(field).dir = 'auto';
// (the way back from a language just chosen in the list, which the choice left for this start: the bubble after a pick,
// see "the offer of a language"; read once)
const LANGUAGE_UNDO = 'netnou.languageUndo';
const UNDO = takeUndo();

function takeUndo() {
  try {
    // (for the tab that chose, which keeps it over the reload)
    const kept = sessionStorage.getItem(LANGUAGE_UNDO);
    sessionStorage.removeItem(LANGUAGE_UNDO);
    const undo = JSON.parse(kept);
    const known = (code) => LANGUAGES.some(([own]) => own === code);
    const texts = ['now', 'back', 'loading', 'offline', 'close'];
    return undo?.to === language && known(undo.back) && (undo.origin?.stored === null || known(undo.origin?.stored)) && texts.every((key) => typeof undo.texts?.[key] === 'string') ? undo : null;
  } catch {
    return null; // nothing kept, or storage blocked
  }
}

// ---------- state ----------

const state = {
  clockOffset: 0, // server time minus browser time, seconds
  vehicles: new Map(),
  drawList: [],
  counts: {}, // vehicles per mode in the whole area, from the server
  kinds: null, // the modes the timetable has, from the server: a chip for each of them
  loaded: null, // map section and detail the vehicles were last requested for
  stations: [],
  stationsLoaded: null, // map section the stations were requested for
  realtimeAt: null,
  scheduleOnly: 0, // answers without realtime data in a row
  // For telling an outage from a start, see realtimeState(): since when (browser clock, ms)
  // the page has been asking, and whether the server has had realtime data since then, current or not; and
  // whether the last answer left the page saying that there are no delay data.
  askingSince: Date.now(),
  hadRealtime: false,
  saidOutage: false,
  online: false, // last poll delivered vehicles
  polled: false, // the map's questions have had an answer or have failed: before that, a connection is not known to be lost (connectionLost)
  lost: false, // the map's last question failed: the connection is lost, not a server that loads its timetable (#382)
  sentOpened: false, // the details of the address were opened with the answer the page was sent with, the map not yet put on them (takeSent)
  areaKnown: false, // api/area has answered: the map shows the area
  areaShown: false, // the map shows the area: as api/area answered, or as the page held it at a start without a connection (#366)
  addressOpened: false, // what the address of the page names has been asked for (openAddress)
  viewAsked: false, // the address of a display named the section of the map, which the stop it names then does not move (loadArea)
  outline: [], // the edge of the area: rings of [lat, lon]; none where the instance has no area
  bbox: null, // the rectangle around the area, or around all the instance covers: [south, west, north, east]
  thinned: false, // the last answer left vehicles out: zoomed out, where a screen cannot take them all
  many: true, // the last answer held thousands of vehicles (MANY); assumed until the first one is there
  enabled: new Set(MODES),
  display: OPENED_AS_DISPLAY, // the map without the controls, see "display mode"
  colorBy: loadSetting('colorBy', 'mode') === 'delay' ? 'delay' : 'mode',
  flags: loadSetting('flags', true) !== false, // the vehicles carry their delay as a flag
  theme: 'auto', // one of THEMES, see there
  times: 'both', // one of TIMES, see there
  change: readChange(loadSetting('change', CHANGE_DEFAULT)) ?? CHANGE_DEFAULT, // the minutes a rider wants at a stop to change, see there
  pace: paceOf(loadSetting('pace', PACE)), // the pace a rider walks at, in km/h, see there
  walk: walkOf(loadSetting('walk', WALK)), // the longest walk they want, in minutes, see there
  without: [], // the kinds of transport they leave out of connections, of MODES
  clock: loadSetting('clock', true) !== false, // the board of a stop has a clock
  board: null, // the share of the screen in percent the open stop takes as a board, or null for its details (see "the board")
  extra: [], // the further stops on the board of the open stop: [{ path, joined }], see "a board of several stops"
  adding: null, // while the search is to add a stop to the board: { block } or { block: null } for a block of its own
  asking: null, // while the details ask where to go, or where from, see "where to?"
  selection: null, // { type: 'trip' | 'station' | 'line', id, data }, see select()
  lines: [], // the lines and directions of the open stop that are chosen to be shown, none for every line (#164, choice.js)
  directions: null, // what there is to choose from at the open stop: { id, list } as api/departures has it
  view: 'departures', // what the open stop shows, of VIEWS in panel.js: its next departures or all its lines (#255)
  hits: [], // what can be pointed at on the map: { x, y, r, vehicle or station; named: a stop with its name on the map }, see draw()
  nameHits: [], // (and the names of stops: { box, station }, which a tap takes as their marks, hitTest; the crosshair steps from mark to mark)
  waysDrawn: null, // the ways of a list on the map, as they were drawn last: { onMap, zoom, at }, or null (wayHit)
  covers: [], // the boxes of the bubbles, which hide what is under them: [x, y, width, height]
  alone: false, // whether the map has only the vehicles of what is open, all others being hidden (standingOut)
  peek: null, // the id of the vehicle a pointer rests on while vehicles are dots: drawn as zoomed in, see "the peek"
  chosenAt: null, // where on the screen the chosen vehicle is drawn, if it is in view: { x, y, … }
  position: null, // the visitor's own while they have it shown: { lat, lon, accuracy in metres, stale }
  follow: false, // the map stays centred on it
  banner: null, // what the banner says for as long as it is so
  note: null, // what it says in its place for a moment, on something the visitor did
};
// Stored are the modes switched off, so that a mode added later starts switched on.
const hiddenModes = loadSetting('hiddenModes', []);
if (Array.isArray(hiddenModes)) for (const mode of MODES) if (hiddenModes.includes(mode)) state.enabled.delete(mode);

const now = () => Date.now() / 1000 + state.clockOffset;

// Colors live in style.css so that canvas and DOM share one palette.
let colors = {};
function readColors() {
  const style = getComputedStyle(document.documentElement);
  const get = (name) => style.getPropertyValue(name).trim();
  colors = { mode: {}, delay: {}, letters: get('--letters'), stopEdge: get('--stop-edge'), text: get('--text'), bg: get('--bg'), border: get('--border'), accent: get('--accent'), muted: get('--text-muted'), veil: get('--veil'), veilLine: get('--veil-line'), location: get('--location') };
  for (const mode of DRAW_ORDER) colors.mode[mode] = get(`--mode-${mode}`);
  for (const cls of ['early', 'ok', 'minor', 'major', 'severe', 'none']) colors.delay[cls] = get(`--delay-${cls}`);
}
readColors();

// Light or dark: the visitor's choice in the settings, or 'auto' for what the
// device has. first.js puts it on the page, before this script runs and again
// whenever it changes; the colours drawn here follow.
const THEMES = ['auto', 'light', 'dark'];
// The colour a browser gives its own bars, one per scheme (index.html), each as the file has it.
const barColors = [...document.querySelectorAll('meta[name="theme-color"]')].map((meta) => ({ meta, own: meta.content, scheme: meta.media.includes('dark') ? 'dark' : 'light' }));

function applyTheme() {
  // (without first.js the page stays light)
  window.applyColorScheme?.();
  // (a browser picks the bar colour by the device's scheme: with a choice, both say the chosen one)
  const chosen = barColors.find(({ scheme }) => scheme === state.theme)?.own;
  for (const { meta, own } of barColors) meta.content = chosen ?? own;
  readColors();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  applyTheme();
  draw();
});

// ---------- map ----------

/**
 * A style for MapLibre out of a URL template for raster tiles. Of the
 * placeholders besides {z}, {x} and {y} it knows {s}, the subdomains a to c,
 * and {r}, "@2x" on a dense screen. A tile shows as soon as it is there:
 * fading it in would have the map drawn frame after frame while tiles arrive.
 */
function rasterStyle(template) {
  const url = template.replace('{r}', window.devicePixelRatio > 1 ? '@2x' : '');
  const tiles = url.includes('{s}') ? ['a', 'b', 'c'].map((subdomain) => url.replace('{s}', subdomain)) : [url];
  return { version: 8, sources: { tiles: { type: 'raster', tiles, tileSize: 256, maxzoom: 19 } }, layers: [{ id: 'tiles', type: 'raster', source: 'tiles', paint: { 'raster-fade-duration': 0 } }] };
}

/**
 * A style with the names on the map in the visitor's language. Styles for
 * tiles in the OpenMapTiles scheme, which most vector tiles follow, ask for
 * the English name of a place (name_en) before its local one; here the name
 * in the visitor's language takes the place of the English one. A style that
 * names places in another way stays as it is.
 */
function localizedStyle(style) {
  if (language === 'en') return style;
  const own = ['coalesce', ['get', `name:${language}`], ['get', 'name']];
  const rewrite = (value) => (!Array.isArray(value) ? value : value[0] === 'get' && value[1] === 'name_en' ? own : value.map(rewrite));
  const localized = (layer) => ({ ...layer, layout: { ...layer.layout, 'text-field': rewrite(layer.layout['text-field']) } });
  return { ...style, layers: style.layers.map((layer) => (layer.layout?.['text-field'] ? localized(layer) : layer)) };
}

let map;
try {
  map = new MapLibreMap({
    container: 'map',
    // Which part of the world to show, and with which map, the server says
    // (see loadArea). Until then the map has no style, not even an empty one:
    // without one MapLibre draws nothing, and the map of the area is the
    // first it loads. That one it shows without fading its labels in, in a
    // handful of frames where it would take dozens.
    center: [0, 0],
    zoom: MIN_ZOOM,
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    // (a display on a wall is looked at, not moved)
    interactive: !FIXED,
    // North is up until it is turned (#418, "which way is up"), and the view
    // stays flat. (Close to north it goes there by itself, see "moveend" there.)
    dragRotate: false,
    pitchWithRotate: false,
    bearingSnap: 0,
    touchPitch: false,
    maxPitch: 0,
    // (added in loadArea, with the credits for the data)
    attributionControl: false,
    locale: {
      'Map.Title': t('map.label'),
      'NavigationControl.ZoomIn': t('map.zoomIn'),
      'NavigationControl.ZoomOut': t('map.zoomOut'),
      'AttributionControl.ToggleAttribution': t('map.credits'),
    },
  });
} catch (err) {
  // MapLibre draws with WebGL 2, which an old browser lacks and a locked-down
  // one refuses. Without a map there is nothing to show.
  showBanner(t('map.unsupported'));
  throw err;
}
// (by two fingers once its style has come, see mayTurn; by the keys around the crosshair, see turnKey)
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();
// Whether a part of the map's setup failed, its style, a list of tiles or its
// icons, and not one of its tiles: as at a start without a connection where
// the browser's copies have gone stale and the service worker keeps none. Set
// up anew as the server answers (showArea, #366). MapLibre says what failed in
// the console only where nobody listens, so it is said here.
let mapUnset = false;
map.on('error', (event) => {
  if (!event.tile) mapUnset = true;
  console.error(event.error ?? event);
});
// (what its keys do, for a screen reader: the frame and the cross that show it has them are in style.css)
map.getCanvas().setAttribute('aria-describedby', 'map-keys');

/** Brings a section of the map into view, with the map turned as it is (MapLibre by itself turns it back to north). */
const fitMap = (bounds, options) => map.fitBounds(bounds, { bearing: map.getBearing(), ...options });

// The area is far larger than a screen at street level, so only what is in
// view (plus a margin, so that small pans need no reload) is requested.
// Zoomed out, where hundreds of vehicles are dots, a reduced form without
// route geometry is enough.
/** [south, west, north, east] of a map section, widened on every side by a share of its height and width. */
function boxAround(bounds, margin) {
  const lat = (bounds.getNorth() - bounds.getSouth()) * margin;
  const lon = (bounds.getEast() - bounds.getWest()) * margin;
  return [bounds.getSouth() - lat, bounds.getWest() - lon, bounds.getNorth() + lat, bounds.getEast() + lon];
}
const boxQuery = (box) => box.map((v) => v.toFixed(4)).join(',');
const boxCovers = (box, bounds) => box[0] <= bounds.getSouth() && box[1] <= bounds.getWest() && box[2] >= bounds.getNorth() && box[3] >= bounds.getEast();
// Whether there is a pointer that can rest on something without pressing it:
// a mouse can, a finger cannot.
const hovering = matchMedia('(hover: hover)');
// An answer with more vehicles than the first number counts as one of
// thousands, until one has fewer than the second.
const MANY = [3000, 2500];
/**
 * How much of each vehicle the map asks for. Zoomed in, its way along its
 * route. Zoomed out it is a dot, and its way in the next minute, as closely
 * as a dot shows it, is all the map draws of it: a pointer that rests on it is also told
 * where it goes ('lite'). Without such a pointer nothing would show that, and
 * among thousands of vehicles it is not worth twice the size: the answer is
 * then the smallest there is ('minimal').
 */
const detailWanted = () => (map.getZoom() >= LABEL_ZOOM ? 'full' : hovering.matches && !state.many ? 'lite' : 'minimal');
/** The zoom a request names, in quarters: where a screen cannot take every vehicle, the answer is thinned out for that zoom. */
const zoomAsked = () => Math.floor(map.getZoom() * 4) / 4;

/**
 * The kinds of transport that are switched on, for the request for the
 * vehicles, where any is off: the answer leaves the others out, and where it
 * is thinned out, more of these fit.
 */
function modesQuery() {
  const on = MODES.filter((mode) => state.enabled.has(mode));
  return on.length === MODES.length ? '' : `&modes=${on.join(',')}`;
}

// As many vehicles as the server takes to be asked for by their trips (VEHICLES_MAX in server/index.js).
const VEHICLES_ASKED = 60;

/** Whether one has got off the ride of this number of an open connection: its vehicle, which goes on elsewhere, is one of the others then. */
const gotOff = ({ data }, k) => {
  const { arr, arrDelay } = data?.connection.legs.filter(({ kind }) => kind === 'ride')[k]?.until ?? {};
  return arr + (arrDelay ?? 0) < now() - GONE_S;
};

/** The trips whose vehicles are chosen on the map, each with a ring: that of an open trip, those of an open connection's rides (#430) until one has got off, or of the next one of a list (#438). */
const chosenTrips = (selection) => (selection?.type === 'trip' ? [selection.id] : selection?.type === 'connection' ? tripsAsked(selection.id).filter((_, k) => !gotOff(selection, k)) : selection?.type === 'journeys' ? selection.onMap?.trips[0] ?? [] : []);

/** Whether an open connection leaves in more than an hour (MINUTES_MAX): where the other vehicles of its lines are now tells its rider nothing yet (#470). */
const hoursAhead = ({ data }) => Boolean(data) && connectionLeaves(data.connection) - now() > MINUTES_MAX * 60;

/**
 * The vehicles that are on the map alone at a time, all others being hidden:
 * with a line open its own (#442), with a connection those it rides with,
 * from wherever they come until one has got off, and of the others of its
 * lines those that are on a stretch one rides, either way (#430), not hours before it leaves (hoursAhead); with a list of connections those they
 * all ride with (#438). Null where none is hidden.
 * @param alone whether others were hidden until now: they do not come back between one line or list and the next
 */
function standingOut(selection, time, alone) {
  // (until the first answer: opened from the whole map all stay until then)
  if (selection?.opening && !selection.data && (selection.type === 'line' || ofJourney(selection))) return alone ? new Set() : null;
  // (one without connections has them all, unless it is for another time: where they are now is not where they are then, #470)
  if (selection?.type === 'journeys') return selection.onMap?.trips.length ? new Set(selection.onMap.trips.flat()) : selection.when ? new Set() : null;
  if (selection?.type !== 'connection') return selection?.ids ?? null;
  if (!selection.data) return null;
  return new Set([...chosenTrips(selection), ...(hoursAhead(selection) ? [] : selection.along ?? []).filter(({ from, until }) => from <= time && time <= until).map(({ id }) => id)]);
}

/**
 * What a visitor has picked, for the request for the vehicles: those of an
 * open line, the one of an open trip, those of the lines an open
 * connection takes and those the connections of a list ride with are on the
 * map at every zoom, also where the answer is thinned out.
 */
function pickedQuery() {
  const selection = state.selection;
  const trips = selection?.type === 'journeys' ? [...new Set(selection.onMap?.trips.flat())].slice(0, VEHICLES_ASKED) : chosenTrips(selection);
  const picked = trips.map((id) => `&vehicle=${encodeURIComponent(id)}`).join('');
  if (selection?.type === 'trip' || selection?.type === 'journeys') return picked;
  if (selection?.type === 'connection') return hoursAhead(selection) ? picked : `${picked}&lines=1`;
  if (selection?.type === 'line') return `&${new URLSearchParams({ line: selection.line.name, mode: selection.line.mode, agency: selection.line.agency, ...(selection.line.at ? { at: selection.line.at.join(',') } : {}) })}`;
  return '';
}

/**
 * After something was picked or let go of: where vehicles are left out, they
 * are asked for again at once, so that what is picked comes and what no
 * longer is goes. `before` is pickedQuery() as it was.
 */
function pickedChanged(before) {
  if (state.thinned && pickedQuery() !== before) poll();
}

/** The vehicles of an answer in the smallest form, which has a column for each property, as an object each. */
function fromColumns({ now, ahead, vehicles: { id, line, mode, delay, unit, at, between } }) {
  // (seconds from now, and how far it is by then from where it is now, in 1e-5 degrees)
  const knot = (i, seconds, north, east) => [now + seconds, (at[4 * i] + north) / 1e5, (at[4 * i + 1] + east) / 1e5];
  const knotsBetween = (i) => (between[i] ?? []).flatMap((seconds, k, steps) => (k % 3 ? [] : knot(i, seconds, steps[k + 1], steps[k + 2])));
  return id.map((value, i) => ({
    id: value,
    line: line[i],
    mode: mode[i],
    delay: delay[i],
    unit: unit[i] ?? undefined,
    // where it is now, where it stops or turns on the way, and where it is in `ahead` seconds
    knots: [...knot(i, 0, 0, 0), ...knotsBetween(i), ...knot(i, ahead, at[4 * i + 2], at[4 * i + 3])],
  }));
}
/** How many metres a pixel of the map stands for at a latitude and a zoom level. */
const metresPerPixel = (lat, zoom) => (EQUATOR_M * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);

// All that is Netnou's own is drawn on one canvas lying on the map. The mouse
// and the fingers go through it to the map (see .overlay-canvas in style.css).
const canvas = el('canvas', { class: 'overlay-canvas' });
map.getCanvasContainer().append(canvas);
const ctx = canvas.getContext('2d');
let viewSize = { x: 0, y: 0 };

function resizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  const container = map.getContainer();
  viewSize = { x: container.clientWidth, y: container.clientHeight };
  canvas.width = Math.round(viewSize.x * dpr);
  canvas.height = Math.round(viewSize.y * dpr);
  canvas.style.width = `${viewSize.x}px`;
  canvas.style.height = `${viewSize.y}px`;
  draw();
}

// The map moves frame by frame, also while it zooms, and the canvas with it.
map.on('move', () => draw());
map.on('resize', resizeCanvas);

// ---------- vehicle positions ----------

/**
 * Position at a time along knots [t0, lat0, lon0, t1, lat1, lon1, …]; k = knot being approached.
 * Same interpolation as positionAt in server/lib/timetable.js.
 */
function positionAt(knots, time) {
  const n = knots.length;
  if (time <= knots[0]) return { lat: knots[1], lon: knots[2], k: -1 };
  for (let k = 3; k < n; k += 3) {
    if (time < knots[k]) {
      const span = knots[k] - knots[k - 3];
      const f = span > 0 ? (time - knots[k - 3]) / span : 1;
      const moving = knots[k + 1] !== knots[k - 2] || knots[k + 2] !== knots[k - 1];
      return {
        lat: knots[k - 2] + (knots[k + 1] - knots[k - 2]) * f,
        lon: knots[k - 1] + (knots[k + 2] - knots[k - 1]) * f,
        k: moving ? k : -1,
      };
    }
  }
  return { lat: knots[n - 2], lon: knots[n - 1], k: -1 };
}

function applyVehicles(list) {
  const seen = new Set();
  for (const v of list) {
    seen.add(v.id);
    const known = state.vehicles.get(v.id);
    if (known) Object.assign(known, v);
    else state.vehicles.set(v.id, { ...v, label: vehicleLabel(v.line), lat: null, lon: null });
  }
  for (const id of state.vehicles.keys()) if (!seen.has(id)) state.vehicles.delete(id);
  state.drawList = [...state.vehicles.values()].sort((a, b) => DRAW_ORDER.indexOf(a.mode) - DRAW_ORDER.indexOf(b.mode));
  // (those that have come show with the next frame, those that have gone go with it)
  askDraw();
}

// ---------- drawing ----------

let lastDraw = 0;
// When the next frame is due, see frame(): at once where something has
// changed that the canvas shows, or a marker is still gliding; else after
// the fastest vehicle on the screen has moved half a pixel (quietMs).
let drawAsked = true;
let settling = false;
let quietMs = FRAME_MS;

// Whether the delays drawn now are the last ones known, long without an
// answer: grey then, as in the lists, flags and colours alike (see "a
// connection lost"). draw() sets it for the map, drawLineVehicles() for the
// stops of a line, before they draw.
let delaysHeld = false;

function vehicleColor(v) {
  return state.colorBy === 'delay' ? colors.delay[delaysHeld ? 'none' : delayClass(v.delay)] : colors.mode[v.mode] ?? colors.mode.other;
}

/** By name, numbers by their value: N2 before N10. For the order within a group, which must not change from frame to frame. */
const byLabel = (a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }) || (a.id < b.id ? -1 : 1);

// (the helpers that draw a vehicle draw on the map, or where they are given another canvas: the stops of a line)
function setLabelFont(label, c = ctx) {
  c.font = `700 ${label.length > 3 ? 8 : label.length > 2 ? 9.5 : 11}px system-ui, sans-serif`;
}

/** The path of a box with round corners. */
function roundedBox(x, y, w, h, radius, c = ctx) {
  c.beginPath();
  if (c.roundRect) c.roundRect(x, y, w, h, radius);
  else c.rect(x, y, w, h);
}

/**
 * The arrowhead of what is under way, pointing along the angle a from a
 * circle of radius r around (x, y). In the colours set; drawn before what it
 * belongs to, which covers its base.
 */
function drawArrow(x, y, r, a, c = ctx) {
  c.beginPath();
  c.moveTo(x + Math.cos(a) * (r + 6), y + Math.sin(a) * (r + 6));
  c.lineTo(x + Math.cos(a + 0.6) * r, y + Math.sin(a + 0.6) * r);
  c.lineTo(x + Math.cos(a - 0.6) * r, y + Math.sin(a - 0.6) * r);
  c.closePath();
  c.stroke();
  c.fill();
}

/** The round marker of a vehicle, with its name where there is room for one. */
function drawDisc(x, y, r, v, labeled, c = ctx) {
  // outline and label are white in both themes
  c.strokeStyle = '#fff';
  c.fillStyle = vehicleColor(v);
  c.lineWidth = labeled ? 1.5 : 1;
  c.beginPath();
  c.arc(x, y, r, 0, 2 * Math.PI);
  c.fill();
  c.stroke();
  if (!labeled) return;
  c.fillStyle = colors.letters;
  setLabelFont(v.label, c);
  c.fillText(v.label, x, y + 0.5);
}

/**
 * The ring around the chosen vehicle, in its colour. Drawn before its marker,
 * so that the arrow and the flag of the marker lie on it and not under it.
 * The ring has a thin edge of white on its inside and its outside, as the
 * markers have one: the route of the trip has the same colour and runs right
 * under it, and the edges keep the two apart.
 * @param w the width of a marker for several, 0 for a round one
 */
function drawRing(x, y, r, w, color) {
  // (the outline of the marker, moved out by RING_GAP; further as it closes in after the tap, sightGrip)
  const gap = RING_GAP + sightGrip();
  if (w) roundedBox(x - w / 2 - gap, y - r - gap, w + 2 * gap, 2 * (r + gap), r + gap);
  else {
    ctx.beginPath();
    ctx.arc(x, y, r + gap, 0, 2 * Math.PI);
  }
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = RING_WIDTH + 2 * RING_EDGE;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = RING_WIDTH;
  ctx.stroke();
}

/**
 * The flag a vehicle carries at its shoulder (delayFlag in panel.js), in its
 * colour. None when the vehicles are coloured by delay: the colour says both
 * then. And none at all for a visitor who has switched the flags off.
 */
function flagOf(v, live) {
  if (state.colorBy !== 'mode' || !state.flags) return null;
  const flag = delayFlag(v.delay, live);
  return flag && { text: flag.text, color: colors.delay[delaysHeld ? 'none' : flag.color] };
}

/** The flag of a vehicle at x, y: its width. */
function drawFlag(at, y, flag, c = ctx, mirrored = false) {
  c.font = '700 9px system-ui, sans-serif';
  const w = flag.text === '?' ? 12 : c.measureText(flag.text).width + 6;
  // (mirrored: at the other shoulder of its disc, as on a rail on the right, towards the names of the stops)
  const x = mirrored ? at - 2 * VEHICLE_R * 0.55 - w : at;
  c.fillStyle = flag.color;
  roundedBox(x, y, w, 12, 4, c);
  c.fill();
  // (with the white edge of the markers: a flag may have about the colour of the one it sits on, green on an S-Bahn)
  c.strokeStyle = '#fff';
  c.lineWidth = 1;
  c.stroke();
  c.fillStyle = colors.letters;
  c.fillText(flag.text, x + w / 2, y + 6.5);
  return w;
}

/**
 * The mark of a stop: a white pill with a dot in the colour of each kind that
 * calls there (stopMark), the same in both themes, as the vehicles keep their
 * colours. Its size, as stopMark gives it.
 */
function drawStop(x, y, modes, big) {
  const kinds = MODES.filter((mode) => modes.includes(mode));
  const mark = stopMark(kinds.length, big);
  roundedBox(x - mark.w / 2, y - mark.h / 2, mark.w, mark.h, mark.corner);
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.strokeStyle = colors.stopEdge;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  kinds.forEach((mode, i) => {
    ctx.beginPath();
    ctx.arc(x + mark.dots[i][0], y + mark.dots[i][1], mark.dot, 0, 2 * Math.PI);
    ctx.fillStyle = colors.mode[mode] ?? colors.mode.other;
    ctx.fill();
  });
  return mark;
}

/**
 * The mark of a favourite stop (#245): a white heart with the dots of its
 * kinds (heartMark), its edge as the pill has it. Its size, as heartMark gives it.
 */
function drawHeartStop(x, y, modes, big) {
  const kinds = MODES.filter((mode) => modes.includes(mode));
  const mark = heartMark(kinds.length, big);
  const shape = heartShape(x, y, mark.size);
  ctx.fillStyle = '#fff';
  ctx.fill(shape);
  ctx.strokeStyle = colors.stopEdge;
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.stroke(shape);
  // (as many as have a place in it)
  kinds.slice(0, mark.dots.length).forEach((mode, i) => {
    ctx.beginPath();
    ctx.arc(x + mark.dots[i][0], y + mark.dots[i][1], mark.dot, 0, 2 * Math.PI);
    ctx.fillStyle = colors.mode[mode] ?? colors.mode.other;
    ctx.fill();
  });
  return mark;
}

const HEART = new Path2D(mdiHeart);
/** The outline of the heart of mdiHeart, with the middle of the mark at x, y and its box of 24 this many px. */
function heartShape(x, y, size) {
  const shape = new Path2D();
  shape.addPath(HEART, new DOMMatrix().translate(x - (HEART_MIDDLE[0] / 24) * size, y - (HEART_MIDDLE[1] / 24) * size).scale(size / 24));
  return shape;
}

// The ring of an open favourite follows its heart at the same distance all
// round, RING_GAP as the ring of a pill: the outline grown by a wide stroke,
// less the outline grown by a narrower one, which a path alone cannot say.
// So it is cut on a canvas of its own, once for each heart and set of
// colours, and laid on the map from there.
const heartRings = new Map();
function heartRing(x, y, modes, big) {
  const kinds = MODES.filter((mode) => modes.includes(mode)).map((mode) => colors.mode[mode] ?? colors.mode.other);
  const dpr = ctx.getTransform().a;
  const key = `${kinds.join()} ${big} ${dpr}`;
  if (!heartRings.has(key)) heartRings.set(key, cutHeartRing(kinds, big, dpr));
  const ring = heartRings.get(key);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(ring, Math.round(x * dpr - ring.width / 2), Math.round(y * dpr - ring.height / 2));
  ctx.restore();
}

function cutHeartRing(kinds, big, dpr) {
  const { size } = heartMark(kinds.length, big);
  const side = Math.ceil((size + 2 * (RING_GAP + RING_WIDTH + RING_EDGE + 2)) * dpr);
  const canvasOf = () => (typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(side, side) : Object.assign(document.createElement('canvas'), { width: side, height: side }));
  // (what lies from `from` to `to` px outside the heart, in one style)
  const band = (canvas, from, to, style) => {
    const c = canvas.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const shape = heartShape(side / dpr / 2, side / dpr / 2, size);
    c.lineJoin = 'round';
    c.fillStyle = style;
    c.strokeStyle = style;
    c.lineWidth = 2 * to;
    c.fill(shape);
    c.stroke(shape);
    c.globalCompositeOperation = 'destination-out';
    c.lineWidth = 2 * from;
    c.fill(shape);
    c.stroke(shape);
    return c;
  };
  // (the colours of the kinds round it as kindsRing has them, on white edges)
  const colour = canvasOf();
  let style = kinds[0] ?? colors.mode.other;
  if (kinds.length > 1) {
    style = colour.getContext('2d').createConicGradient(-Math.PI / 2, side / dpr / 2, side / dpr / 2);
    kinds.forEach((kind, i) => {
      style.addColorStop(i / kinds.length, kind);
      style.addColorStop((i + 1) / kinds.length, kind);
    });
  }
  band(colour, RING_GAP, RING_GAP + RING_WIDTH, style);
  const ring = canvasOf();
  const c = band(ring, RING_GAP - RING_EDGE, RING_GAP + RING_WIDTH + RING_EDGE, '#fff');
  c.globalCompositeOperation = 'source-over';
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.drawImage(colour, 0, 0);
  return ring;
}

// ---------- the lines of a stop to show (#164) ----------

// Beside "Departures" a chip says which lines a stop's departures are of: all,
// or only those chosen. It opens a sheet to choose them in, each line by its
// badge as the departures have it, its directions as chips beside it; its
// cross shows every line again. A direction is a line with where it goes next
// (choice.js).

/** The names of the lines whose badges say their kind at the open stop (twoKinds, panel.js), as its departures have them. */
const kindsSaid = (list) => twoKinds([state.selection?.data?.today], list);

/** The directions of the open stop there is to choose from, if they are known: as api/departures lists them. */
const stopDirections = () => (state.directions && state.directions.id === state.selection?.data?.id ? state.directions.list : null);

/** What a direction is called: where its trips go, and where another direction of its line goes there too, by way of where. */
function directionName(direction, list) {
  const twin = list.some((other) => other !== direction && other.mode === direction.mode && other.line === direction.line && other.to === direction.to);
  return twin ? t('choice.via', { to: direction.to, stop: direction.next }) : direction.to;
}

/**
 * The line below the name of the open stop: the switch between its next
 * departures and all its lines (#255), and the chip of the lines the
 * departures are of. A board has no switch, as it shows the departures
 * alone: "Departures" and the chip. A screen on a wall has neither: it shows
 * its stop as it was set up, at a platform those of the platform, and nobody
 * is to choose there.
 */
function departuresSub(board = false) {
  return toDom(departuresSubOf(FIXED || board ? null : state.view, FIXED ? null : choiceChip(), drawing()));
}

/** Shows the stops of the open line in its other direction (#256), with what the last answer had of them. */
function showWay(way) {
  const selection = state.selection;
  if (selection?.type !== 'line' || !selection.data || selection.way === way) return;
  selection.way = way;
  // (as the details show it, also without a connection: without the number of its vehicles then, see showSelection)
  showSelection();
}

/** Shows the next departures of the open stop, or all its lines (#255): those of the last answer at once, if it had them, and asked for anew. */
function showView(view) {
  if (view === state.view || state.selection?.type !== 'station') return;
  state.view = view;
  // (with its step in the history, for Back and Forward to open it so: openAddress)
  history.replaceState({ ...(history.state ?? {}), view }, '', location.href);
  showSelection(false);
  loadSelection();
}

/** The chip: every line, or "only" and the directions chosen (panel.js); a tap on it opens the sheet, its cross shows all again (see the details' clicks). */
function choiceChip() {
  const list = stopDirections() ?? [];
  const both = kindsSaid(list);
  // (a line chosen whole as its directions, as the sheet ticks them)
  return choiceChipOf(chosenWays(state.lines, list).map((direction) => ({ ...direction, name: directionName(direction, list), both: both.has(direction.line) })), drawing());
}

// The sheet in which they are chosen: a dialog as the one of the notes.
const choiceDialog = $('choice');
closesByClick(choiceDialog, $('choice-close'));
// (the focus goes back to the chip, built anew meanwhile; not where other details have taken the place of those it was opened in, closeChoice, which have it)
choiceDialog.addEventListener('close', () => {
  if (!panel.contains(document.activeElement)) (panelHead.querySelector('.choice-open') ?? panel).focus({ preventScroll: true });
});

/** Closes the sheet of the directions, where other details take the place of those it was opened in. */
function closeChoice() {
  if (choiceDialog.open) choiceDialog.close();
}

function openChoice() {
  renderChoice();
  choiceDialog.showModal();
  $('choice-list').parentNode.scrollTop = 0;
}

/** Fills the sheet: every line with its directions, on where they are shown. */
function renderChoice() {
  const list = stopDirections();
  const node = $('choice-list');
  if (!list) {
    node.replaceChildren(el('p', { text: document.documentElement.hasAttribute('data-lost') ? t('panel.loadFailed') : t('panel.loading') }));
    return;
  }
  const focused = node.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  const all = !state.lines.length;
  // (one chosen has a check mark, style.css)
  const chip = (key, pressed, children, onclick) => {
    const mark = icon(mdiCheck);
    mark.classList.add('check');
    return el('button', { type: 'button', class: 'chip', 'aria-pressed': String(pressed), data: { key }, onclick }, [mark, ...children]);
  };
  const lines = [];
  for (const direction of list) {
    const last = lines.at(-1);
    if (last && last.mode === direction.mode && last.line === direction.line) last.directions.push(direction);
    else lines.push({ mode: direction.mode, line: direction.line, directions: [direction] });
  }
  const chosen = new Set(chosenWays(state.lines, list));
  const keys = list.map(({ key }) => key);
  const both = kindsSaid(list);
  // (a line: its badge, as the departures have it, and beside it its directions; the badge is no button, the chips say
  // their line to a screen reader)
  const line = ({ mode, line: name, directions }) => el('li', {}, [
    el('span', { class: 'choice-line', 'aria-hidden': 'true' }, [toDom(lineBadge(name, mode, drawing(), both.has(name)))]),
    el('span', { class: 'choice-ways' }, directions.map((direction) => {
      const to = directionName(direction, list);
      const button = chip(direction.key, chosen.has(direction), [el('span', { class: 'name', text: to })], () => applyChoice(toggled(shownKeys(state.lines, list), direction.key, keys)));
      button.dataset.mode = direction.mode;
      button.setAttribute('aria-label', t('choice.direction', { line: lineSaid(direction.line, direction.mode), to }));
      return button;
    })),
  ]);
  // (under their kinds where there are several, as "Alle Linien" has them: a tram 4 and a bus 4 are not told apart by colour alone)
  const kindOf = (mode) => (DRAW_ORDER.includes(mode) ? mode : 'other');
  const kinds = [...new Set(lines.map(({ mode }) => kindOf(mode)))];
  node.replaceChildren(
    // (every direction: chosen while none is, and a tap on it takes back what is)
    chip('', all, [el('span', { class: 'name', text: t('choice.all') })], () => applyChoice([])),
    ...kinds.flatMap((kind) => [
      ...(kinds.length > 1 ? [el('h3', { class: 'rows-head', text: t(`mode.${kind}`) })] : []),
      el('ul', { class: 'choice-lines' }, lines.filter(({ mode }) => kindOf(mode) === kind).map(line)),
    ]),
  );
  if (focused !== null && focused !== undefined) node.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}

/**
 * Shows these lines of the open stop, every one for none: in the address,
 * in its favourite if it is one, and asked for anew, as the server chooses
 * among the departures before it counts them (#164).
 */
function applyChoice(keys) {
  const data = state.selection?.data;
  if (state.selection?.type !== 'station' || !data) return;
  state.lines = keys;
  state.selection.linesAsked = true;
  delete state.selection.linesWanted;
  if (state.display) writeAddress();
  else history.replaceState(history.state, '', `${location.pathname}${boardQuery(location.search, state.board, state.extra, state.lines, whenHere())}`);
  if (isFavourite(favourites, 'stops', data)) {
    favourites = withChoice(favourites, data, keys);
    keepFavourites();
  }
  if (choiceDialog.open) renderChoice();
  // (the chip at once; the departures with the answer)
  showSelection(false);
  loadSelection();
}

/**
 * An open stop: its departures as they came (the answer of api/departures, or
 * what a board keeps of a further stop), its id and the kinds that call
 * there – as its station on the map has them, else as its departures say.
 */
function openStop(place) {
  const data = place.departures && !Array.isArray(place.departures) ? place.departures : place;
  // (a stop the search found has no id: by its name and place)
  const station = state.stations.find((each) => (data.id === undefined ? sameStop(data, each) : each.id === data.id));
  if (station) return { id: station.id, modes: station.modes, places: station.places ?? null };
  if (data.modes) return { id: data.id, modes: data.modes, places: null };
  const seen = new Set((data.departures ?? []).map((departure) => departure.mode));
  return { id: data.id, modes: MODES.filter((mode) => seen.has(mode)), places: null };
}

/**
 * Where the marks of a station are on the screen: from PLACES_ZOOM one at
 * each of its places, where its modes stop apart (#234), those that would
 * touch as one (mergePlaces); else one at its own point.
 * @param station { lat, lon, modes }
 * @param places its places as api/stations has them, or null
 * @returns [{ x, y, modes }]
 */
function marksOf(station, places, zoom, big, project) {
  if (zoom < PLACES_ZOOM || !places) {
    const [x, y] = project(station.lat, station.lon);
    return [{ x, y, modes: station.modes }];
  }
  return mergePlaces(places.map((place) => {
    const [x, y] = project(place.lat, place.lon);
    return { x, y, modes: place.modes };
  }), big, MODES);
}

/**
 * The line of a walk on the screen (routeShown): along its way, and where it
 * begins or ends at a stop with a mark of its own on to that mark, or to that
 * of its places it is nearest to.
 * @returns [{ x, y }, …]
 */
function walkLine({ points, from, to }, zoom, big, project) {
  const line = points.map(({ lat, lon }) => {
    const [x, y] = project(lat, lon);
    return { x, y };
  });
  const markOf = (stop, { x, y }) => {
    const { modes, places } = openStop(stop);
    const far = (mark) => Math.hypot(mark.x - x, mark.y - y);
    return marksOf({ lat: stop.lat, lon: stop.lon, modes }, places, zoom, big, project).reduce((best, mark) => (far(mark) < far(best) ? mark : best));
  };
  return [...(from ? [markOf(from, line[0])] : []), ...line, ...(to ? [markOf(to, line.at(-1))] : [])];
}

/** What has been drawn of the ways of a list at a zoom, kept until there is another: the points of each way, and the path of each stroke. */
function strandsAt(onMap, zoom) {
  const { strands, laid, size } = onMap;
  if (strands?.zoom !== zoom || strands.laid !== laid || strands.size !== size) onMap.strands = { zoom, laid, size, points: new Map(), paths: new Map() };
  return onMap.strands;
}

/** The points of a way of a list at a zoom, one that is ridden or one that a vehicle still has to come (`before`), in pixels from the anchor (strands.js). */
function pointsAt(onMap, way, zoom) {
  const { points } = strandsAt(onMap, zoom);
  if (!points.has(way)) points.set(way, onMap.laid.strand([...onMap.laidWays, ...onMap.laidComing ?? []].indexOf(way), 1 / metresPerPixel(onMap.laid.anchor[0], zoom), onMap.size));
  return points.get(way);
}

/**
 * The strokes the ways of a list are drawn with, one for each kind of
 * transport, so that where they lie on each other they are no darker; those
 * of the next connection over the others. All are as wide: what is thinner is
 * not ridden (drawComing).
 * @param parts as routeShown has them
 * @returns [{ mode, ways }], the lowest first; two that lie side by side leave a gap (APART_PX in strands.js)
 */
function strokesOf(parts, { next }) {
  const first = new Set(next);
  return [false, true].flatMap((over) => parts.map(({ mode, own }) => ({ mode, ways: own.filter((way) => first.has(way) === over) }))).filter(({ ways }) => ways.length);
}

/**
 * Draws the ways of a list (onMap) as they lie beside each other at a zoom
 * (strands.js): each stroke a path in pixels from the anchor they are laid out
 * from, with north up, kept while the map only moves.
 */
function drawStrands(parts, onMap, zoom, project) {
  const { paths } = strandsAt(onMap, zoom);
  ctx.save();
  ctx.translate(...project(...onMap.laid.anchor));
  ctx.rotate((-map.getBearing() * Math.PI) / 180);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.8;
  for (const { mode, ways } of strokesOf(parts, onMap)) {
    const name = `${mode} ${onMap.next.includes(ways[0])}`;
    let kept = paths.get(name);
    if (kept?.ways.length !== ways.length || ways.some((way) => !kept.ways.includes(way))) {
      kept = { ways, path: new Path2D() };
      for (const way of ways) {
        const points = pointsAt(onMap, way, zoom);
        for (let i = 0; i < points.length; i += 2) {
          if (i) kept.path.lineTo(points[i], points[i + 1]);
          else kept.path.moveTo(points[i], points[i + 1]);
        }
      }
      paths.set(name, kept);
    }
    ctx.strokeStyle = colors.mode[mode] ?? colors.mode.other;
    ctx.lineWidth = RIDE_PX * onMap.size;
    ctx.stroke(kept.path);
  }
  ctx.restore();
}

/** The rides of an open connection or a list whose vehicles come from elsewhere to where one gets on (comingRides). */
function comingOf(selection) {
  if (selection?.type === 'journeys') return selection.onMap?.coming ?? [];
  if (selection?.type !== 'connection' || !selection.data?.rides) return [];
  const legs = selection.data.connection.legs.filter(({ kind }) => kind === 'ride');
  return comingRides(selection.data.rides.map(({ before }, k) => ({ leg: legs[k], before })));
}

// (how much nearer another part of its way has to be than the one it is on by the timetable, in degrees of latitude: some 25 m)
const COMING_OTHER_DEG = 0.000225;
/**
 * What a vehicle still has to go to where one gets on with it. A way may come
 * by a place more than once, out of a street as into it or round a ring: which
 * part of it the vehicle is on says the timetable, and as its delay is that at
 * its next stop, the place itself, from the stop before that part to the one
 * after it.
 * @param before { path, calls } as api/ways has it
 * @param at { lat, lon }: where the vehicle is drawn
 * @param since how long ago it left where one gets on by the timetable and its delay, in seconds: below 0 while it is to come
 * @returns [lat, lon, …] from the vehicle on, or null once it has left there
 */
function wayThere({ path, calls }, { lat, lon }, since) {
  if (since >= 0) return null;
  const end = path.length / 2 - 1;
  const on = Math.max(0, calls.findLastIndex(([, seconds]) => seconds <= since));
  const pointOf = (call) => calls[Math.max(0, call)]?.[0] ?? end;
  const narrow = Math.cos((lat * Math.PI) / 180);
  let next = end;
  let nearest = Infinity;
  for (let i = pointOf(on - 1); i < pointOf(on + 2); i++) {
    const [y, x, toY, toX] = [path[2 * i] - lat, (path[2 * i + 1] - lon) * narrow, path[2 * i + 2] - path[2 * i], (path[2 * i + 3] - path[2 * i + 1]) * narrow];
    const along = Math.min(1, Math.max(0, -(x * toX + y * toY) / (toX * toX + toY * toY || 1)));
    const off = Math.hypot(x + along * toX, y + along * toY) + (i >= pointOf(on) && i < pointOf(on + 1) ? 0 : COMING_OTHER_DEG);
    if (off > nearest) continue;
    nearest = off;
    next = i + 1;
  }
  return [lat, lon, ...path.slice(2 * next)];
}

/**
 * The points on the screen of what a vehicle still has to go (wayThere): with
 * a list, from where its strand begins (layOut in strands.js) on that, beside
 * the ways that share its street or its tracks, and at its end over to where
 * the way of its ride begins; before that, and with one connection, as it is.
 * @param onMap that of the list, or null
 * @returns [[x, y], …]
 */
function comingLine(onMap, { before, way }, there, zoom, project) {
  const k = onMap?.laidComing?.indexOf(before) ?? -1;
  const { first, lengths } = k < 0 ? { first: Infinity } : onMap.laid.coming[k];
  const next = (before.path.length - there.length) / 2 + 1; // (which point of its way is the next)
  const placeOf = (i) => project(there[2 * i], there[2 * i + 1]);
  const points = [];
  for (let i = 0; i < there.length / 2 && (!i || next + i - 1 < first); i++) points.push(placeOf(i));
  if (!onMap) return points;
  const { x, y, turn } = anchorOn(onMap, project);
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const onScreen = (list, i) => [x + list[i] * cos - list[i + 1] * sin, y + list[i] * sin + list[i + 1] * cos];
  if (k >= 0) {
    const strand = pointsAt(onMap, before, zoom);
    const [from, to] = [points[0], placeOf(1)];
    const gone = next > first ? lengths[next - first] - Math.hypot(to[0] - from[0], to[1] - from[1]) * metresPerPixel(onMap.laid.anchor[0], zoom) : -1;
    for (let i = 0; i < strand.along.length; i++) if (strand.along[i] > gone) points.push(onScreen(strand, 2 * i));
  }
  const [endX, endY] = points.at(-1);
  const [toX, toY] = onScreen(pointsAt(onMap, way, zoom), 0);
  let left = 0;
  for (let i = points.length - 1; i > 0 && left < COMING_EASE_PX; i--) {
    const [atX, atY] = points[i];
    points[i] = [atX + (toX - endX) * (1 - left / COMING_EASE_PX), atY + (toY - endY) * (1 - left / COMING_EASE_PX)];
    left += Math.hypot(points[i - 1][0] - atX, points[i - 1][1] - atY);
  }
  return points;
}

/**
 * Of the vehicles one gets on that are still to come there the way from each
 * to that stop: thin, as one does not ride it, in the colour of its kind, and
 * shorter as it comes. Without it a vehicle would stand out beside no line.
 * The map is not put on it (fitList, fitConnection).
 */
function drawComing(selection, zoom, project, time) {
  const onMap = selection?.type === 'journeys' && selection.onMap?.laid ? selection.onMap : null;
  const strokes = new Map(); // (by kind, so that where two lie on each other they are no darker)
  for (const one of comingOf(selection)) {
    const { trip, dep, mode, before } = one;
    const vehicle = state.vehicles.get(trip);
    if (!vehicle || vehicle.lat === null || !placeNow(vehicle, time)) continue;
    const there = wayThere(before, vehicle, time - (vehicle.delay ?? 0) - dep);
    if (!there) continue;
    if (!strokes.has(mode)) strokes.set(mode, new Path2D());
    comingLine(onMap, one, there, zoom, project).forEach(([x, y], i) => (i ? strokes.get(mode).lineTo(x, y) : strokes.get(mode).moveTo(x, y)));
  }
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.8;
  // (that of the first connection on top, as its way is, strokesOf)
  for (const [mode, path] of [...strokes].reverse()) {
    ctx.strokeStyle = colors.mode[mode] ?? colors.mode.other;
    ctx.lineWidth = COMING_PX * (onMap?.size ?? 1);
    ctx.stroke(path);
  }
  ctx.restore();
}

/** What lies on the map, as boxes [left, top, width, height] in px of it: the header card, the details, the credits and the map's buttons. */
function coveredBoxes() {
  const edges = map.getContainer().getBoundingClientRect();
  const credits = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
  return [...[$('controls'), panel, credits].filter((card) => card && !card.hidden).map((card) => card.getBoundingClientRect()), ...mapButtonBoxes()]
    .map(({ left, top, width, height }) => [left - edges.left, top - edges.top, width, height]);
}

// The names of the lines on the ways of a list (#438), as the badges of its
// rows have them (style.css): their least width, the space beside the name,
// their height, their corner, and the white edge around them, which parts them
// from their way as it does a vehicle. That they are not round tells them from
// those, and all alike, as large as there. A tap on one opens the next connection that takes its line there (openHit).
const WAY_NAME = { least: 30, beside: 7, height: 20, corner: 6, edge: 2, letters: 13 };
const POSITION_REACH = 20; // how far the ring around the visitor's position is from it, in pixels (draw)

/** How much larger the ways and their names are beside a board than beside a list, as its type is, which is read from afar (style.css). */
function boardSize() {
  return state.board === null ? 1 : Math.min(2, Math.max(1, parseFloat(getComputedStyle(panelBody).fontSize) / 23));
}

/** Whether the names have their places: not while the page brings the map to the ways (fitList); once it is there they are spread out for what is in sight. */
function waysSettled(onMap) {
  if (!onMap.fitting) return true;
  if (map.isMoving()) return false;
  onMap.fitting = false;
  onMap.names = undefined;
  return true;
}
map.on('moveend', () => {
  if (state.selection?.onMap?.fitting) askDraw();
});

/** Where on the screen the ways of a list are laid out from, and by what angle they are turned around it (strands.js). */
function anchorOn(onMap, project) {
  const [x, y] = project(...onMap.laid.anchor);
  return { x, y, turn: (-map.getBearing() * Math.PI) / 180 };
}

/**
 * Where the names on the ways of a list go at this frame, clear of the cards
 * and of the visitor: first those of its two ends, beside the ways and not
 * across them (placeStopNames in strands.js), then those of its lines on
 * their ways, clear of the ends and of where one changes (placeLabels), and
 * where there is room then those of the stops where one gets on, changes and
 * gets off with the next connection, at any zoom.
 * @param open, marks, dots the marks of the open stops and of the others, and the dots where the map has none, as draw() has them
 * @param riding the boxes of the vehicles of the next connection with their rings, which lie over the names of the stops
 * @param covered what lies on the map (coveredBoxes)
 * @returns { lines: [{ x, y, w, h, text, mode, connection, size }], stops }: of the lines their middle, how large they are (more beside a
 *   board), and the first connection that takes the line there; of the stops a Map from the mark to { left, y, box }
 */
function namesOnWays(onMap, zoom, project, { open, marks, dots, riding = [] }, covered) {
  if (!onMap.laid) return { lines: [], stops: new Map() };
  const { size = 1 } = onMap;
  const { least, beside, height, edge, letters } = WAY_NAME;
  const context = drawing();
  const view = { width: viewSize.x, height: viewSize.y, covered };
  const at = anchorOn(onMap, project);
  const ways = onMap.laidWays.map((way) => pointsAt(onMap, way, zoom));
  const next = new Set(ways.filter((_, k) => onMap.next.includes(onMap.laidWays[k])));
  const reach = (mark) => {
    const out = mark.ringed ? mark.out ?? RING_GAP + RING_WIDTH : 0;
    return [mark.x - mark.w / 2 - out, mark.y - mark.h / 2 - out, mark.w + 2 * out, mark.h + 2 * out];
  };
  const sizeOf = ({ x, y, w, h }) => ({ x, y, w, h });
  const visitor = state.position ? [project(state.position.lat, state.position.lon)].map(([x, y]) => [x - POSITION_REACH, y - POSITION_REACH, 2 * POSITION_REACH, 2 * POSITION_REACH]) : [];
  const taken = [...visitor, ...open.map(reach)];
  const changing = [...marks.filter((mark) => mark.ringed), ...dots].map(reach);
  // (each stop once, on its mark or on the first dot of it; dots that lie on each other, as those of the S-Bahn and the U-Bahn at one place, are one to go round)
  const settled = waysSettled(onMap);
  const changes = (settled ? onMap.changes : []).flatMap((change) => {
    const mark = marks.find(({ id, ringed }) => ringed && id === change.station) ?? dots.find(({ key }) => key === change.station);
    if (!mark) return [];
    if (mark.hit) return [{ key: change.station, mark, of: [mark], ...sizeOf(mark) }];
    Object.assign(mark, { name: change.name, modes: [change.mode], station: { id: change.station, name: change.name, lat: change.lat, lon: change.lon, modes: [change.mode] } });
    const of = dots.filter(({ x, y, w, h }) => Math.abs(x - mark.x) < w && Math.abs(y - mark.y) < h);
    const [left, top, right, bottom] = [Math.min(...of.map(({ x, w }) => x - w / 2)), Math.min(...of.map(({ y, h }) => y - h / 2)), Math.max(...of.map(({ x, w }) => x + w / 2)), Math.max(...of.map(({ y, h }) => y + h / 2))];
    return [{ key: change.station, mark, of, x: (left + right) / 2, y: (top + bottom) / 2, w: right - left, h: bottom - top }];
  });
  const joined = new Set(changes.flatMap(({ of }) => of));
  const stops = new Map();
  const placeStops = (named, must, boxes) => {
    const names = named.map(({ key, mark: { space, name }, x, y, w, h }) => ({ key, x, y, w, h, space, width: nameWidth(name) * size, tall: NAME_HEIGHT * size, must }));
    const placed = placeStopsOnWays(names, ways, at, { ...view, taken: boxes, first: next }, onMap.sides);
    for (const { key, mark } of named) if (placed.has(key)) stops.set(mark, placed.get(key));
    return placed;
  };
  const ends = placeStops(open.filter((mark) => mark.open).map((mark) => ({ key: mark.id, mark, ...sizeOf(mark) })), true, [...taken, ...changing, ...riding]);
  const written = [...ends.values()].map(({ box }) => box);
  if (!settled) {
    onMap.sides = ends;
    return { lines: [], stops };
  }
  for (const { mark: { name } } of changes) nameWidth(name); // (measured in the font of the stops)
  ctx.font = `700 ${letters}px system-ui, sans-serif`; // (as drawWayNames)
  const [first] = onMap.connections;
  const names = onMap.lines.map(({ line, mode, both, ways, connections }) => {
    const text = badgeText(line, mode, context, both);
    return {
      key: `${mode} ${line}`, text, mode, w: (Math.max(least, ctx.measureText(text).width + 2 * beside) + 2 * edge) * size, h: (height + 2 * edge) * size,
      lines: ways.map((way, k) => ({ way, points: pointsAt(onMap, way, zoom), first: connections[k] === first })), takes: new Map(ways.map((way, k) => [way, connections[k]])),
    };
  });
  // (up to the letters of the two ends: the box of a name is empty above and below them, and a short way has no room to spare)
  const letteredBoxes = written.map(([left, top, width, tall]) => [left, top + 3, width, tall - 6]);
  onMap.names = placeNamesOnWays(names, at, { ...view, taken: [...taken, ...letteredBoxes, ...changing] }, onMap.names);
  const lines = names.flatMap(({ key, text, mode, w, h, takes }) => {
    const place = onMap.names.get(key);
    return place ? [{ x: place.x, y: place.y, w, h, text, mode, connection: takes.get(place.way), size }] : [];
  });
  onMap.sides = new Map([...ends, ...placeStops(changes, false, [...taken, ...written, ...riding, ...marks.map(reach), ...dots.filter((dot) => !joined.has(dot)).map(reach), ...changes.filter(({ mark }) => !mark.hit).map(reach), ...lines.map(({ x, y, w, h }) => [x - w / 2, y - h / 2, w, h])])]);
  return { lines, stops };
}

/** Draws the names of lines where namesOnWays has them. */
function drawWayNames(names) {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { x, y, w, h, text, mode, size } of names) {
    const [corner, edge, letters] = [WAY_NAME.corner * size, WAY_NAME.edge * size, WAY_NAME.letters * size];
    ctx.font = `700 ${letters}px system-ui, sans-serif`;
    ctx.fillStyle = '#fff';
    roundedBox(x - w / 2, y - h / 2, w, h, corner + edge);
    ctx.fill();
    ctx.fillStyle = colors.mode[mode] ?? colors.mode.other;
    roundedBox(x - w / 2 + edge, y - h / 2 + edge, w - 2 * edge, h - 2 * edge, corner);
    ctx.fill();
    ctx.fillStyle = colors.letters;
    ctx.fillText(text, x, y + 0.5);
  }
  ctx.restore();
}

/** The dashed lines that join the marks of a station (#234), and those of the walks of a connection: dark on the light map, light on the dark one; so many times as large. */
function drawJoins(lines, size = 1) {
  if (!lines.length) return;
  ctx.beginPath();
  for (const [start, ...others] of lines) {
    ctx.moveTo(start.x, start.y);
    for (const { x, y } of others) ctx.lineTo(x, y);
  }
  ctx.strokeStyle = colors.text;
  ctx.lineWidth = 2 * size;
  ctx.setLineDash([3 * size, 4 * size]);
  ctx.stroke();
  ctx.setLineDash([]);
}

const DOT_PX = 9; // how wide it is, with its edge

/** The dot of a stop on the route of what is open, in the colour of its kind, so many times as large. */
function stopDot(x, y, mode, size) {
  ctx.beginPath();
  ctx.arc(x, y, 3.5 * size, 0, 2 * Math.PI);
  ctx.fillStyle = colors.bg;
  ctx.fill();
  ctx.strokeStyle = colors.mode[mode] ?? colors.mode.other;
  ctx.lineWidth = 2 * size;
  ctx.stroke();
}

/**
 * The colour of the ring around an open stop (#234): those of its kinds in
 * turn around it, as the dot under a bubble shows those of the vehicles in it,
 * and as a chosen vehicle has a ring in its own colour.
 */
function kindsRing(x, y, modes) {
  const kinds = MODES.filter((mode) => modes.includes(mode)).map((mode) => colors.mode[mode]);
  if (kinds.length < 2 || !ctx.createConicGradient) return kinds[0] ?? colors.mode.other;
  const ring = ctx.createConicGradient(-Math.PI / 2, x, y);
  kinds.forEach((color, i) => {
    ring.addColorStop(i / kinds.length, color);
    ring.addColorStop((i + 1) / kinds.length, color);
  });
  return ring;
}

// The widths of the names of stops, in the font they are drawn in (draw), measured once each.
const nameWidths = new Map();
function nameWidth(name) {
  let width = nameWidths.get(name);
  if (width === undefined) {
    width = ctx.measureText(name).width;
    nameWidths.set(name, width);
  }
  return width;
}

function stationShown(station, zoom) {
  if (zoom >= ALL_STATIONS_ZOOM) return station.modes.some((mode) => state.enabled.has(mode));
  if (zoom >= STATION_ZOOM) return station.modes.some((mode) => RAIL_MODES.includes(mode) && state.enabled.has(mode));
  return false;
}

/**
 * The route the map draws for what is selected (#148): of a trip, its path
 * and its stops at their platforms; of a line, the paths of its trips of the
 * day and the stations they call at; of a connection (#430), each of its
 * rides as of a trip, from where one gets on to where one gets off, and its
 * walks; of a list of connections the ways and walks of all it shows (#438),
 * a part for each kind of transport, and the walk where one gets there on foot
 * as well.
 * Each stop has a key by which the
 * stations of the map are told to be one of them (`calls`, `keyOf`): the id
 * of its station, or for a line, whose route has the places of its stations
 * alone, that place, as api/stations has it too. Null where nothing with a
 * route is selected.
 * A walk from or to one of the two stops the connection is between has that
 * stop with it (`from`, `to`): it goes on to the mark of it, which is not
 * where its platforms are.
 * @param selection state.selection
 * @returns { parts: [{ paths, mode, stops: [{ lat, lon, key }], keyOf, calls, own }], walks: [{ points: [{ lat, lon }, …], from, to }] } or null; of a list
 *   `own` are the ways (onMap) of the part
 */
function routeShown(selection) {
  const parts = [];
  const walks = [];
  const ride = ({ path, stops, mode }) => parts.push({ paths: [path], mode, stops: stops.map(({ lat, lon, station }) => ({ lat, lon, key: station })), keyOf: (station) => station.id });
  if (selection?.type === 'trip' && selection.data) ride(selection.data);
  else if (selection?.type === 'connection' && selection.data) {
    const shown = fromHere(selection);
    const { from, to, connection: { legs } } = shown;
    const way = connectionWay(shown);
    way.rides.forEach(ride);
    walks.push(...way.walks.map((points) => ({ points })));
    if (walks.length && legs[0].kind === 'walk' && !legs[0].own) walks[0].from = from;
    if (walks.length && legs.at(-1).kind === 'walk') walks.at(-1).to = to;
  } else if (selection?.type === 'journeys' && selection.data) {
    const { place, from, to, walk } = fromHere(selection);
    if (walk) walks.push({ points: walk.path ? pointsOf(walk.path) : [place ?? from, to], from: place ? null : from, to });
    const { ways = [], walks: between = [] } = selection.onMap ?? {};
    walks.push(...between);
    // (where kinds cross, that of the first connection is on top)
    for (const mode of [...new Set(ways.map((way) => way.mode))].reverse()) {
      const own = ways.filter((way) => way.mode === mode);
      parts.push({ paths: own.map(({ path }) => path), mode, stops: own.flatMap(({ stops }) => stops.map(({ lat, lon, station }) => ({ lat, lon, key: station }))), keyOf: (station) => station.id, own });
    }
  }
  else if (selection?.type === 'line' && selection.route) {
    const { paths, stations } = selection.route;
    const keyOf = (station) => `${station.lat},${station.lon}`;
    const stops = [];
    for (let i = 0; i < stations.length; i += 2) stops.push({ lat: stations[i], lon: stations[i + 1], key: keyOf({ lat: stations[i], lon: stations[i + 1] }) });
    parts.push({ paths, mode: selection.line.mode, stops, keyOf });
  }
  if (!parts.length && !walks.length) return null;
  return { parts: parts.map((part) => {
    const keys = new Set(part.stops.map((stop) => stop.key));
    return { ...part, calls: (station) => keys.has(part.keyOf(station)) };
  }), walks };
}

/** The parts of a route with those of its stops that are seen at a zoom: from afar only where one gets on, changes and gets off, which is all a list has. */
function stopsSeen(route, selection, zoom) {
  const parts = route?.parts ?? [];
  if (zoom >= ROUTE_STOPS_ZOOM || selection?.type === 'journeys') return parts;
  return selection?.type === 'connection' ? parts.map((ride) => ({ ...ride, stops: [ride.stops[0], ride.stops.at(-1)] })) : [];
}

/**
 * The ring of the mark of a stop of the selected route: in the colour of its
 * mode, or where one changes there of both in turn, ROUTE_RING_GAP out from
 * the pill and with white edges, as the ring of
 * an open stop has them; round a heart, the heart's own ring.
 */
function routeRing(mark, modes, big) {
  if (mark.favourite) {
    heartRing(mark.x, mark.y, modes, big);
    return;
  }
  const pill = stopMark(mark.kinds.length, big);
  roundedBox(mark.x - pill.w / 2 - ROUTE_RING_GAP, mark.y - pill.h / 2 - ROUTE_RING_GAP, pill.w + 2 * ROUTE_RING_GAP, pill.h + 2 * ROUTE_RING_GAP, pill.corner + ROUTE_RING_GAP);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = RING_WIDTH + 2 * RING_EDGE;
  ctx.stroke();
  ctx.strokeStyle = kindsRing(mark.x, mark.y, modes);
  ctx.lineWidth = RING_WIDTH;
  ctx.stroke();
}

/**
 * Where a vehicle is at a time, as positionAt gives it. Without a connection
 * one whose known way has ended is not where that ended: it leaves the map
 * (null); the open trip's goes on by the stops the page holds, where its list
 * puts it (openPlace). See "a connection lost".
 */
const placeNow = (v, time) => (beyondKnown(v, time) ? openPlace(v.id, time) : positionAt(v.knots, time));
/** Whether the known way of a vehicle has ended, without a connection that could say how it goes on. */
const beyondKnown = (v, time) => !state.online && time > v.knots[v.knots.length - 3];

function draw() {
  const time = now();
  // The time the markers glide by (ease, below). Where vehicles have just
  // come, that of one frame however long the last one is ago: the glide of a
  // marker to where it now belongs starts with this frame.
  const dt = Math.min(performance.now() - lastDraw, drawAsked ? FRAME_MS : 1000);
  lastDraw = performance.now();
  drawAsked = false;
  settling = false;

  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, viewSize.x, viewSize.y);

  const zoom = map.getZoom();
  const project = (lat, lon) => {
    const point = map.project([lon, lat]);
    return [point.x, point.y];
  };
  // How far a degree is in pixels here, for how far a marker is from where it
  // belongs: along the parallel, and along the meridian at the middle of the
  // view (near enough; the map is flat, and however it is turned, as far).
  const centreLat = map.getCenter().lat;
  const pxPerLon = (512 * 2 ** zoom) / 360;
  const pxPerLat = pxPerLon / Math.cos((centreLat * Math.PI) / 180);
  // (the soonest the next quiet frame could be needed, by the fastest there could be; see quietMs after the vehicles)
  const soonest = Math.max(FRAME_MS, (1000 * STILL_PX * metresPerPixel(centreLat, zoom)) / FASTEST_M_S);
  let fastest = 0; // pixels a second, of the fastest vehicle on the screen
  // (half a pixel of the screen, in pixels of the page)
  const still = STILL_PX / (window.devicePixelRatio || 1);
  // (with a margin: a marker whose centre is just outside still reaches in)
  const onScreen = (x, y) => x > -30 && y > -30 && x < viewSize.x + 30 && y < viewSize.y + 30;
  const hits = [];
  const nameHits = [];
  const selection = state.selection;

  // Everything outside the area, where vehicles are only followed roughly, is
  // greyed out: the whole view with the area as its hole. On this canvas and
  // not as a layer of the map, whose colours the dark theme turns round (see
  // --map-filter in style.css).
  if (state.outline.length) {
    const edge = new Path2D();
    for (const ring of state.outline) {
      for (let i = 0; i < ring.length; i++) {
        const [x, y] = project(ring[i][0], ring[i][1]);
        if (i) edge.lineTo(x, y);
        else edge.moveTo(x, y);
      }
      edge.closePath();
    }
    const veil = new Path2D(edge);
    veil.rect(0, 0, viewSize.x, viewSize.y);
    ctx.fillStyle = colors.veil;
    ctx.fill(veil, 'evenodd');
    ctx.strokeStyle = colors.veilLine;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.stroke(edge);
  }

  // Stops (#222): each a pill with the dots of its kinds (drawStop), and its
  // name beside it from the zoom namedAt says, where there is room. A station
  // whose modes stop at places apart has a mark at each from PLACES_ZOOM
  // (marksOf), every one with its name, and dashed lines join them, so that
  // they show as one station (#234). Under the vehicles, which may stand on
  // them; the lines under the marks. A favourite stop is a heart
  // (drawHeartStop), at every zoom and with its name from FAVOURITE_NAME_ZOOM
  // (#245). Below ALL_STATIONS_ZOOM, where the map has no stops of its own,
  // it lies above the vehicles, which would hide it there (`lifted`, drawn
  // after them); from there with the other stops, under them.
  // The route of the selected trip, or that of the selected line: where its
  // trips of the day run (#148). Lines in the colour of the mode, one stroke
  // for all, so that where they lie on each other they are no darker; under
  // the stops and their names. Its stops are the marks of the stations it
  // calls at, from zoom 11, each in a ring of its colour (routeRing): one
  // mark for a stop, where a dot of its own would stand beside the mark –
  // the platform of a trip is not where the mark of its station is, between
  // its platforms – or on it. Where the map has no mark of the station, a dot
  // where the route stops; a station it passes keeps its mark as it is.
  // Of a connection each ride so, and its walks as the marks of a station are
  // joined (drawJoins).
  // Of a list of connections the ways of all, side by side where kinds of
  // transport share them (drawStrands).
  const route = routeShown(selection);
  const strands = selection?.type === 'journeys' && Boolean(selection.onMap?.laid);
  // Under them the way of each vehicle that is still to come to where one
  // gets on with it (drawComing).
  drawComing(selection, zoom, project, time);
  if (strands && route) drawStrands(route.parts, selection.onMap, zoom, project);
  for (const { paths, mode } of strands ? [] : route?.parts ?? []) {
    ctx.save();
    ctx.beginPath();
    for (const path of paths) {
      for (let i = 0; i < path.length; i += 2) {
        const [x, y] = project(path[i], path[i + 1]);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
    }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = colors.mode[mode] ?? colors.mode.other;
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = RIDE_PX;
    ctx.stroke();
    ctx.restore();
  }
  const big = zoom >= 15; // (the marks of the stops)
  // (the ways of a list beside a board, and what belongs to them, are read from afar, boardSize)
  const larger = (selection?.type === 'journeys' && selection.onMap?.size) || 1;
  drawJoins((route?.walks ?? []).map((walk) => walkLine(walk, zoom, big, project)), larger);
  // With a connection or a list of them open, where one gets on, changes and
  // gets off lies with its name over the other stops and the visitor's
  // position, as the names of the lines do: painted right before the vehicles.
  const raised = [];
  const paint = (one) => (ofJourney(selection) ? raised.push(one) : one());
  const routeParts = stopsSeen(route, selection, zoom);
  // (the stops with the ring of an open one, below: the one a trip or line was opened from, the two ends of a connection)
  const ends = ofJourney(selection) && selection.data ? [...(placeOf(selection) ? [] : [selection.data.from.id]), selection.data.to.id] : [];
  const isOpen = (id) => ends.includes(id) || id === selection?.fromStop?.id;

  const above = zoom < ALL_STATIONS_ZOOM;
  const shownFavourites = FIXED ? [] : favourites.stops; // (a screen on a wall shows what its address says)
  const isFavouriteStop = (stop) => shownFavourites.some((kept) => sameStop(kept, stop));
  const marks = [];
  const joins = [];
  const drawn = new Set(); // (the stations whose marks are on the map)
  for (const station of state.stations) {
    if (!stationShown(station, zoom)) continue;
    const favourite = isFavouriteStop(station);
    if (favourite && above) continue;
    const parts = marksOf(station, station.places, zoom, big, project);
    if (!parts.some(({ x, y }) => onScreen(x, y))) continue;
    drawn.add(station.id);
    for (const [a, b] of joiningLines(parts)) joins.push([parts[a], parts[b]]);
    // (of a station the route calls at, the mark of the place of its mode: those of its other modes stay as they are)
    const calledAt = isOpen(station.id) ? [] : routeParts.filter((ride) => ride.calls(station));
    for (const part of parts) {
      const rides = calledAt.filter(({ mode }) => part.modes.includes(mode));
      const hit = { x: part.x, y: part.y, r: STOP_HIT_PX, station, ...(ofJourney(selection) && (rides.length || isOpen(station.id)) ? { raised: true } : {}) };
      hits.push(hit);
      marks.push({ x: part.x, y: part.y, kinds: part.modes, id: station.id, name: station.name, modes: station.modes, favourite, hit, ...(rides.length ? { ringed: true, rides, space: ROUTE_RING_GAP + RING_WIDTH + 4 } : {}) });
    }
  }
  // (the dots where the route stops, of the stations whose mark is not on the map: under the marks of others)
  const dots = [];
  for (const ride of routeParts) {
    const marked = new Set(marks.filter((mark) => mark.rides?.includes(ride)).map((mark) => ride.keyOf(mark.hit.station)));
    for (const stop of ride.stops) {
      if (marked.has(stop.key) || ends.includes(stop.key)) continue;
      const [x, y] = project(stop.lat, stop.lon);
      if (!onScreen(x, y)) continue;
      dots.push({ x, y, w: DOT_PX * larger, h: DOT_PX * larger, space: (DOT_PX / 2) * larger, ringed: true, out: 0, key: stop.key });
      paint(() => stopDot(x, y, ride.mode, larger));
    }
  }
  drawJoins(joins);
  for (const mark of marks) {
    Object.assign(mark, (mark.favourite ? heartMark : stopMark)(mark.kinds.length, big));
    const drawMark = () => {
      if (mark.ringed) routeRing(mark, mark.rides.map(({ mode }) => mode), big);
      (mark.favourite ? drawHeartStop : drawStop)(mark.x, mark.y, mark.kinds, big);
    };
    if (mark.ringed) paint(drawMark);
    else drawMark();
  }
  // The station whose departures are open, at any zoom, and the further stops
  // of its board: on top of the others, each of their marks in a ring in the
  // colours of its kinds (kindsRing), as the chosen vehicle has one in its
  // own, and with their names. So too, while a trip or a line opened from a
  // stop's details is open, that stop (fromStop), chosen as in their list.
  const open = [];
  const openPlaces = selection?.type === 'station' && selection.data?.lat !== undefined
    ? [selection.data, ...(state.board === null ? [] : state.extra.map((stop) => boardStopData.get(stop.path)).filter((place) => place && !place.gone))]
    : (selection?.type === 'trip' || selection?.type === 'line') && selection.fromStop ? [selection.fromStop]
      // (of the connections between two stops both, #430; from where the visitor is, who is on the map there, the one they go to)
      : ofJourney(selection) ? [placeOf(selection) ? null : selection.start, selection.goal].filter((place) => place?.lat !== undefined) : [];
  for (const place of openPlaces) {
    const { id, modes, places } = openStop(place);
    const parts = marksOf({ lat: place.lat, lon: place.lon, modes }, places, zoom, big, project);
    // (its lines, where its marks are not on the map with the others)
    if (!drawn.has(id)) drawJoins(joiningLines(parts).map(([a, b]) => [parts[a], parts[b]]));
    // (the name of the mark nearest the station's own point goes wherever it falls, as an open stop's does)
    const [px, py] = project(place.lat, place.lon);
    const nearest = parts.reduce((best, part) => (Math.hypot(part.x - px, part.y - py) < Math.hypot(best.x - px, best.y - py) ? part : best));
    // (an open favourite has its hearts in rings of their shape, above the vehicles where the others are, see "Stops")
    const loved = isFavouriteStop(place);
    for (const { x, y, modes: kinds } of parts) {
      if (loved) {
        if (!above) paint(() => {
          heartRing(x, y, kinds, big);
          drawHeartStop(x, y, kinds, big);
        });
        open.push({ x, y, ...heartMark(kinds.length, big), kinds, id, name: place.name, modes, open: x === nearest.x && y === nearest.y, ringed: true, space: RING_GAP + RING_WIDTH + 4, favourite: true, lifted: above });
        continue;
      }
      const mark = stopMark(kinds.length, big);
      paint(() => {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(larger, larger);
        // (the outline of the pill moved out by RING_GAP, with white edges, as drawRing has it)
        roundedBox(-mark.w / 2 - RING_GAP, -mark.h / 2 - RING_GAP, mark.w + 2 * RING_GAP, mark.h + 2 * RING_GAP, mark.corner + RING_GAP);
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = RING_WIDTH + 2 * RING_EDGE;
        ctx.stroke();
        ctx.strokeStyle = kindsRing(0, 0, kinds);
        ctx.lineWidth = RING_WIDTH;
        ctx.stroke();
        drawStop(0, 0, kinds, big);
        ctx.restore();
      });
      const out = (RING_GAP + RING_WIDTH) * larger;
      open.push({ x, y, ...mark, w: mark.w * larger, h: mark.h * larger, id, name: place.name, modes, open: x === nearest.x && y === nearest.y, ringed: true, out, space: out + 4 });
    }
  }
  const openIds = new Set(open.map((mark) => mark.id));
  // (the favourites above the vehicles, but for an open one: as the station on
  // the map has them, else as they were kept, where the map has no station)
  const lifted = [];
  if (above) {
    for (const kept of shownFavourites) {
      const station = state.stations.find((each) => sameStop(kept, each)) ?? { ...kept, modes: kept.modes ?? [] };
      if (openIds.has(station.id) || !station.modes.some((mode) => state.enabled.has(mode))) continue;
      const [x, y] = project(station.lat, station.lon);
      if (!onScreen(x, y)) continue;
      lifted.push({ x, y, ...heartMark(station.modes.length, big), kinds: station.modes, id: station.id, name: station.name, modes: station.modes, favourite: true, lifted: true, station });
    }
  }
  const hasName = (mark) => namedAt(mark.modes, zoom) || (mark.favourite && zoom >= FAVOURITE_NAME_ZOOM);
  // (the names of the lines on the ways of a list come first, and those of the stops go round them, but for its two ends and
  // where one changes with the next connection: `beside`)
  ctx.font = '600 12px system-ui, sans-serif';
  const covered = open.length || selection?.type === 'journeys' ? coveredBoxes() : [];
  // (where the vehicles of the next connection were a frame ago, each in its ring)
  const riding = selection?.type === 'journeys' ? chosenTrips(selection).map((id) => state.vehicles.get(id)).filter((v) => v && v.lat !== null).map((v) => {
    const [x, y] = project(v.lat, v.lon);
    const out = LABEL_R + RING_GAP + RING_WIDTH;
    return [x - out, y - out, 2 * out, 2 * out];
  }) : [];
  const { lines: wayNames, stops: beside } = selection?.type === 'journeys' && selection.onMap ? namesOnWays(selection.onMap, zoom, project, { open, marks, dots, riding }, covered) : { lines: [], stops: new Map() };
  // (each end of a list has its name once, also where the map has several marks of it)
  const stopNames = [...open.filter((mark) => mark.open || selection?.type !== 'journeys'), ...marks.filter((mark) => !openIds.has(mark.id) && (hasName(mark) || beside.has(mark))), ...dots.filter((dot) => beside.has(dot)), ...lifted.filter(hasName)].sort(namePrecedence);
  state.waysDrawn = strands ? { onMap: selection.onMap, zoom, at: anchorOn(selection.onMap, project) } : null;
  nameHits.push(...wayNames.map(({ x, y, w, h, text, connection }) => ({ x, y, r: 0, box: [x - w / 2, y - h / 2, w, h], line: text, connection, named: true })));
  paint(() => drawWayNames(wayNames));
  // (the lifted ones get theirs after the vehicles, with them)
  const liftedNames = [];
  // (in a state of its own: the names of the lifted ones come after the
  // vehicles and before their bubbles, which write their lines centred)
  const writeName = (mark, { left, y }) => {
    ctx.save();
    ctx.font = `600 ${12 * (mark.size ?? 1)}px system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.5 * (mark.size ?? 1);
    ctx.strokeStyle = colors.bg;
    ctx.fillStyle = colors.text;
    // (a halo in the colour of the ground, so that the name reads on any map)
    ctx.strokeText(mark.name, left, y + 0.5);
    ctx.fillText(mark.name, left, y + 0.5);
    ctx.restore();
  };
  if (stopNames.length) {
    ctx.font = '600 12px system-ui, sans-serif';
    for (const mark of stopNames) {
      mark.size = mark.open || beside.has(mark) ? larger : 1;
      mark.width = nameWidth(mark.name) * mark.size;
      mark.tall = NAME_HEIGHT * mark.size;
    }
    // (clear of every mark, an open one with its ring)
    const obstacles = [...marks, ...dots, ...open, ...lifted].map(({ x, y, w, h, ringed, out: reach }) => {
      const out = ringed ? reach ?? RING_GAP + RING_WIDTH : 0;
      return [x - w / 2 - out, y - h / 2 - out, w + 2 * out, h + 2 * out];
    });
    const around = stopNames.filter((mark) => !beside.has(mark));
    const lefts = placeNames(around, [...obstacles, ...wayNames.map(({ x, y, w, h }) => [x - w / 2, y - h / 2, w, h]), ...[...beside.values()].map(({ box }) => box)], { width: viewSize.x, height: viewSize.y, covered });
    const places = new Map([...beside, ...around.map((mark, i) => [mark, lefts[i] === null ? null : { left: lefts[i], y: mark.y }])]);
    const withNames = [];
    for (const mark of stopNames) {
      const place = places.get(mark);
      if (!place) continue;
      // A tap on a stop's name opens the stop, as one on its mark, which a
      // vehicle may cover: the name's box as placeNames has it (hitTest).
      const station = mark.station ?? mark.hit?.station ?? state.stations.find((each) => each.id === mark.id);
      if (station) nameHits.push({ x: mark.x, y: mark.y, r: 0, box: [place.left - 2, place.y - mark.tall / 2, mark.width + 4, mark.tall], station, named: true, ...(mark.lifted ? { above: true } : {}), ...(ofJourney(selection) && (mark.open || mark.ringed) ? { raised: true } : {}) });
      if (mark.lifted) liftedNames.push([mark, place]);
      else {
        if (mark.open || mark.ringed) paint(() => writeName(mark, place));
        else writeName(mark, place);
        withNames.push(mark);
      }
    }
    // (a mark whose name is on the map needs no tooltip to say it again; that of an open one is its own)
    for (const mark of withNames) {
      if (mark.hit) mark.hit.named = true;
      else for (const other of marks) if (other.id === mark.id && Math.abs(other.x - mark.x) < 4 && Math.abs(other.y - mark.y) < 4) other.hit.named = true;
    }
  }

  // With a line or a connection open the vehicles on it are the only ones,
  // whatever the filters say (standingOut). Those a connection rides with
  // have the ring as well.
  const own = standingOut(selection, time, state.alone);
  state.alone = Boolean(own);
  // How large the vehicles are, with their name (r) and as dots. Those that
  // stand out are few and what the map is about: they carry their name at any
  // zoom.
  const labeled = zoom >= LABEL_ZOOM;
  const r = zoom >= 14 ? 11 : LABEL_R;
  // A vehicle without a reported delay carries a sign of that – while others
  // have one. Without any realtime data the card says so once (updateStatus).
  // (long without an answer, the delays of those still drawn, the open trip's or line's, are the last ones known: grey,
  // and their question marks as the details have them, delaysLive)
  delaysHeld = !state.online && staleness() === 1;
  const live = delaysHeld ? delaysLive() : realtimeState() === 'live';

  // The visitor's own position, under the vehicles. The ring around it is
  // wider than their markers, the arrow and the ring of the selected one
  // included, so that it shows around a vehicle the visitor is in.
  if (state.position) {
    const { lat, lon, accuracy, stale } = state.position;
    const [x, y] = project(lat, lon);
    const ring = (labeled || own ? r : DOT_R) + 9;
    const color = stale ? colors.muted : colors.location;
    // how far off it may be, in its true size – where that is more than the ring shows anyway
    const spread = accuracy / metresPerPixel(lat, zoom);
    if (spread > ring) {
      ctx.beginPath();
      ctx.arc(x, y, spread, 0, 2 * Math.PI);
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.16;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // the way they face, as a cone of light
    if (facing.way !== null && !stale) {
      const ahead = ((facing.way - map.getBearing() - 90) * Math.PI) / 180;
      const light = ctx.createRadialGradient(x, y, 6, x, y, FACING_CONE_PX);
      light.addColorStop(0, `${color}bf`);
      light.addColorStop(1, `${color}00`);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.arc(x, y, FACING_CONE_PX, ahead - 0.5, ahead + 0.5);
      ctx.closePath();
      ctx.fillStyle = light;
      ctx.fill();
      facing.drawn = facing.way;
    }
    // (white under the colour and around the dot, as around the vehicles: it shows on any map)
    ctx.beginPath();
    ctx.arc(x, y, ring, 0, 2 * Math.PI);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  for (const one of raised) one();

  // vehicles
  // Ease towards the computed position so that a changed delay does not make
  // the marker jump. That also smooths its speed, which the server lets change
  // from one stretch of its way to the next: it follows its vehicle a little
  // behind, the faster the further. That distance is where it belongs, as
  // far as frames are concerned (see `behind`): a marker that only moves on
  // with its vehicle needs no frame before it has moved STILL_PX (quietMs).
  const ease = 1 - Math.exp(-dt / EASE_MS);
  // (how far behind its vehicle a marker follows at a speed, in pixels a second, frames dt apart)
  const behind = (speed) => (ease > 1e-6 ? (speed * (dt / 1000) * (1 - ease)) / ease : (speed * EASE_MS) / 1000);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // The chosen one has a ring around it and is drawn after the others of its
  // kind, so that none of them lies on it. Where it is drawn, if it is in view: { x, y }.
  // (of a connection each of its rides', #430)
  let chosen = null;
  const chosenIds = chosenTrips(selection);
  const isChosen = (v) => chosenIds.includes(v.id);
  const chosenDots = [];
  const named = []; // those that are drawn with their name: { v, x, y, a }
  let peeked = null; // the one a pointer rests on, zoomed out: { v, x, y, a }
  // under way: the direction, towards the next stop
  const headingAt = (v, target) => {
    if (target.k <= 0) return null;
    const [ax, ay] = project(v.knots[target.k - 2], v.knots[target.k - 1]);
    const [bx, by] = project(v.knots[target.k + 1], v.knots[target.k + 2]);
    return Math.atan2(by - ay, bx - ax);
  };

  const left = { all: 0, open: 0 };
  for (const v of state.drawList) {
    if (own ? !own.has(v.id) : !state.enabled.has(v.mode)) {
      // (back on the map it is where it belongs by then: it does not glide there from where it was last drawn)
      v.lat = null;
      continue;
    }
    const target = placeNow(v, time);
    if (!target) continue;
    // (how many are still on it, and how many of them are the open trip's, mapNote)
    left.all++;
    if (beyondKnown(v, time) || isChosen(v)) left.open++;
    if (v.lat === null || Math.abs(target.lat - v.lat) + Math.abs(target.lon - v.lon) > JUMP_DEG) {
      v.lat = target.lat;
      v.lon = target.lon;
    } else {
      v.lat += (target.lat - v.lat) * ease;
      v.lon += (target.lon - v.lon) * ease;
    }
    const [x, y] = project(v.lat, v.lon);
    if (!onScreen(x, y)) continue;
    // (how fast it moves here: along the stretch of its way it is on)
    let speed = 0;
    if (target.k > 0) {
      const { knots } = v, k = target.k;
      const seconds = knots[k] - knots[k - 3];
      if (seconds > 0) speed = Math.hypot((knots[k + 1] - knots[k - 2]) * pxPerLat, (knots[k + 2] - knots[k - 1]) * pxPerLon) / seconds;
    }
    fastest = Math.max(fastest, speed);
    // (still on its way to where it belongs, further than it follows its vehicle at this speed: the next frame follows at once)
    if (!settling && Math.hypot((target.lat - v.lat) * pxPerLat, (target.lon - v.lon) * pxPerLon) > still + 1.5 * behind(speed)) settling = true;

    if (!labeled && !own) {
      // (the one a pointer rests on after the loop, over the others: see "the peek")
      if (v.id === state.peek) {
        peeked = { v, x, y, a: headingAt(v, target) };
        continue;
      }
      hits.push({ x, y, r: 10, ring: VEHICLE_RING_PX, vehicle: v });
      // (the chosen one after the loop)
      if (isChosen(v)) chosenDots.push(chosen = { x, y, dot: v });
      else drawDisc(x, y, DOT_R, v, false);
      continue;
    }
    named.push({ v, x, y, a: headingAt(v, target) });
  }
  mapNote(left, selection);
  quietMs = Math.max(soonest, Math.min(Math.max(soonest, QUIET_MAX_MS), fastest > 0 ? (1000 * still) / fastest : Infinity));
  for (const { x, y, dot } of chosenDots) {
    drawRing(x, y, DOT_R, 0, vehicleColor(dot));
    drawDisc(x, y, DOT_R, dot, false);
  }
  // The peek: the dot a pointer rests on is drawn as it is zoomed in, with
  // its line, the arrowhead of where it heads and its delay, over the dots
  // around it, for as long as the pointer stays. A finger does not rest: a
  // tap opens the trip.
  if (peeked) {
    const { v, x, y, a } = peeked;
    const big = LABEL_R;
    if (isChosen(v)) {
      drawRing(x, y, big, 0, vehicleColor(v));
      chosen = { x, y };
    }
    ctx.strokeStyle = '#fff';
    ctx.fillStyle = vehicleColor(v);
    ctx.lineWidth = 1.5;
    if (a !== null) drawArrow(x, y, big, a);
    drawDisc(x, y, big, v, true);
    const flag = flagOf(v, live);
    if (flag) drawFlag(x + big * 0.55, y - big - 5, flag);
    hits.push({ x, y, r: big + 3, ring: VEHICLE_RING_PX, vehicle: v });
  }

  // Which of them are at one place: so close that one would hide the other,
  // and standing there together or heading the same way. Two that only pass
  // each other are not. The first one found at a place stands for it.
  const groups = [];
  for (const entry of named) {
    const home = groups.find(([first]) => {
      const limit = entry.v.near === first.v.id ? NEAR_OUT_PX : NEAR_IN_PX;
      if (Math.abs(entry.x - first.x) > limit || Math.abs(entry.y - first.y) > limit) return false;
      if (entry.a === null || first.a === null) return entry.a === first.a;
      return Math.cos(entry.a - first.a) > 0.85; // within about 30 degrees
    });
    if (home) home.push(entry);
    else groups.push([entry]);
  }
  for (const group of groups) for (const { v } of group) v.near = group.length > 1 ? group[0].v.id : null;

  // One vehicle at a place is a round marker. Trains that run coupled (the
  // server says which, see `unit` in docs/api.md) are one marker with the name
  // of each. Whatever else is at one place – buses at a stop, trains that
  // stand at the same platform – is in a bubble above it, drawn last and so
  // on top of all else.
  const bubbles = [];
  const holdsChosen = (group) => group.some((member) => isChosen(member.v));
  // What a bubble covers cannot be pointed at through it (hiddenByBubble).
  const covers = [];
  const drawBubble = (group) => {
    const [{ x, y, a }] = group;
    const members = group.map((member) => member.v).sort(byLabel);
    const flags = members.map((member) => flagOf(member, live));
    // One flag on the bubble where it is the same for all in it; else each has its own, which takes some room.
    const shared = flags[0] && flags.every((flag) => flag?.text === flags[0].text) ? flags[0] : null;
    const flagged = !shared && flags.some(Boolean);
    const perRow = members.length <= 3 ? members.length : Math.ceil(Math.sqrt(members.length));
    const rows = Math.ceil(members.length / perRow);
    const cell = 2 * r + 3;
    const across = cell + (flagged ? 11 : 0);
    const down = cell + (flagged ? 5 : 0);
    const pad = 5;
    const padTop = pad + (flagged ? 2 : 0);
    const w = perRow * across + 2 * pad + (flagged ? 4 : 0);
    const h = rows * down + padTop + pad;
    // above the place, or below it where there is no room above; and within the sides of the map
    const below = y - 14 - h < 4;
    const bx = Math.max(4, Math.min(viewSize.x - w - 4, x - w / 2));
    const by = below ? y + 14 : y - 14 - h;
    const tip = Math.max(bx + 12, Math.min(bx + w - 12, x));
    const edge = below ? by : by + h;
    const out = below ? -7 : 7;

    ctx.save();
    ctx.shadowColor = 'rgb(0 0 0 / 0.3)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = colors.bg;
    roundedBox(bx, by, w, h, 9);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = 1;
    roundedBox(bx + 0.5, by + 0.5, w - 1, h - 1, 9);
    ctx.stroke();
    // its tip, pointing at the place
    ctx.fillStyle = colors.bg;
    ctx.beginPath();
    ctx.moveTo(tip - 6, edge - Math.sign(out));
    ctx.lineTo(tip, edge + out);
    ctx.lineTo(tip + 6, edge - Math.sign(out));
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(tip - 6, edge - Math.sign(out) * 0.5);
    ctx.lineTo(tip, edge + out);
    ctx.lineTo(tip + 6, edge - Math.sign(out) * 0.5);
    ctx.stroke();

    const cellAt = (i) => [bx + pad + cell / 2 + (i % perRow) * across, by + padTop + down - cell / 2 + Math.floor(i / perRow) * down];
    // (its ring under all the markers: they are too close to each other for a ring to go between them)
    members.forEach((member, picked) => {
      if (!isChosen(member)) return;
      const [cx, cy] = cellAt(picked);
      // (kept within the bubble: at its edge the white of the ring would stand out over it by a hair)
      ctx.save();
      roundedBox(bx, by, w, h, 9);
      ctx.clip();
      drawRing(cx, cy, r, 0, vehicleColor(member));
      ctx.restore();
      chosen = { x: cx, y: cy };
    });
    members.forEach((member, i) => {
      const [cx, cy] = cellAt(i);
      drawDisc(cx, cy, r, member, true);
      if (flagged && flags[i]) drawFlag(cx + r * 0.55, cy - r - 5, flags[i]);
      hits.push({ x: cx, y: cy, r: cell / 2, vehicle: member, top: true });
    });
    if (shared) drawFlag(bx + w - 8, by - 6, shared);
    covers.push([bx, Math.min(by, edge + out), w, h + 7]);

    // The place itself: the small dot a vehicle is on a map zoomed out, with a
    // slice in each of the colours of those in the bubble – and with the
    // direction if all of them are under way together.
    const kinds = [...new Set(group.map((member) => vehicleColor(member.v)))];
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    if (group.every((member) => member.a !== null)) {
      ctx.fillStyle = kinds[0];
      drawArrow(x, y, PLACE_R, a);
    }
    kinds.forEach((color, i) => {
      // (from the top, clockwise; one kind is the whole dot)
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.arc(x, y, PLACE_R, (i / kinds.length - 0.25) * 2 * Math.PI, ((i + 1) / kinds.length - 0.25) * 2 * Math.PI);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    });
    ctx.beginPath();
    ctx.arc(x, y, PLACE_R, 0, 2 * Math.PI);
    ctx.stroke();
  };
  // (the one with the chosen vehicle last)
  for (const group of [...groups].sort((one, other) => holdsChosen(one) - holdsChosen(other))) {
    const [{ v, x, y, a }] = group;
    if (group.length > 1 && !group.every((other) => other.v.unit && other.v.unit === v.unit)) {
      bubbles.push(group);
      continue;
    }
    const color = vehicleColor(v);
    if (group.length === 1) {
      if (isChosen(v)) {
        drawRing(x, y, r, 0, color);
        chosen = { x, y };
      }
      ctx.strokeStyle = '#fff';
      ctx.fillStyle = color;
      ctx.lineWidth = 1.5;
      if (a !== null) drawArrow(x, y, r, a);
      drawDisc(x, y, r, v, true);
      const flag = flagOf(v, live);
      if (flag) drawFlag(x + r * 0.55, y - r - 5, flag);
      hits.push({ x, y, r: r + 3, ring: VEHICLE_RING_PX, vehicle: v });
      continue;
    }

    // coupled: one marker in the colour of the mode, as long as its names need
    const members = group.map((member) => member.v).sort(byLabel);
    const widths = members.map((member) => {
      setLabelFont(member.label);
      return Math.max(2 * r - 2, ctx.measureText(member.label).width + 8);
    });
    const w = widths.reduce((sum, width) => sum + width, 2);
    if (holdsChosen(group)) {
      drawRing(x, y, r, w, color);
      chosen = { x, y };
    }
    ctx.strokeStyle = '#fff';
    ctx.fillStyle = color;
    ctx.lineWidth = 1.5;
    // (the arrowhead leaves it where it is heading: at an end, or in between for up and down)
    if (a !== null) drawArrow(x + (w / 2 - r) * Math.cos(a), y, r, a);
    roundedBox(x - w / 2, y - r, w, 2 * r, r);
    ctx.fill();
    ctx.stroke();
    let left = x - w / 2 + 1;
    members.forEach((member, i) => {
      const middle = left + widths[i] / 2;
      ctx.fillStyle = colors.letters;
      setLabelFont(member.label);
      ctx.fillText(member.label, middle, y + 0.5);
      // each name is its own to point at
      hits.push({ x: middle, y, r: Math.max(widths[i] / 2 + 2, 10), ring: VEHICLE_RING_PX, vehicle: member });
      left += widths[i];
      if (i === members.length - 1) return;
      ctx.beginPath();
      ctx.moveTo(left, y - r + 4);
      ctx.lineTo(left, y + r - 4);
      ctx.strokeStyle = 'rgb(255 255 255 / 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
    });
    // (they run by the same times: the delay of one is that of all)
    const flag = flagOf(members[0], live);
    if (flag) drawFlag(x + w / 2 - r * 0.45, y - r - 5, flag);
  }

  // The favourites lifted above the vehicles (see "Stops" above), with their
  // names. A tap finds them before the vehicles under them.
  for (const mark of open) {
    if (!mark.lifted) continue;
    heartRing(mark.x, mark.y, mark.kinds, big);
    drawHeartStop(mark.x, mark.y, mark.kinds, big);
  }
  for (const mark of lifted) {
    drawHeartStop(mark.x, mark.y, mark.kinds, big);
    hits.push({ x: mark.x, y: mark.y, r: Math.max(STOP_HIT_PX, mark.w / 2), station: mark.station, above: true, named: liftedNames.some(([withName]) => withName === mark) });
  }
  for (const [mark, place] of liftedNames) writeName(mark, place);

  for (const group of bubbles) drawBubble(group);

  state.hits = hits;
  state.nameHits = nameHits;
  state.covers = covers;
  // (one alone is kept above the sheet, restSheet: the map of a connection is on all of it)
  state.chosenAt = chosenIds.length === 1 && selection.type === 'trip' ? chosen : null;
  // (what the crosshair aims at, among what this frame has drawn: see "the crosshair"; placed first where the keyboard came by a
  // click and Escape; not between a change of the map's size and its placing anew, when what is on it has moved and it not yet)
  if (keysOnMap()) {
    if (!cross.placed) placeCross();
    const box = map.getContainer();
    if (cross.view.x === viewSize.x && cross.view.y === viewSize.y && box.clientWidth === viewSize.x && box.clientHeight === viewSize.y) aimCross();
  } else if (cross.aim) dropAim();
  // (the card that points to what is open, where it is off the free map)
  placePointer();
  nextFrame();
  // (last: a glide that jumps, where motion is reduced, draws the next frame at once)
  glideToChosen();
}

// A frame draws every vehicle in view: thousands on a map of the whole
// country, which on a slow device takes longer than a frame lasts. So frames
// come as often as they are needed and no oftener: FRAME_MS apart while a
// marker glides or something has changed, else quietMs apart, as the
// vehicles on the screen have it (see draw). Moving the map draws by itself (map.on('move')).
// Between two, the page asks the browser for no frame at all, but waits for
// the next with a timer: a frame asked for draws the page anew, also where
// nothing on it has changed.
let frameTimer = null;
let framePending = false;

// The vehicles on the stops of a line (lineStops in panel.js) are drawn as
// the map draws its own, on a canvas of their own over the line of the
// list, and move along their tracks with the frames: every FRAME_MS while
// they are shown, between two answers of the server too. An element moved by
// a third of a pixel is drawn a whole pixel on now and then by Firefox and
// by Chrome on a phone, whatever moves it; a canvas draws it where it is.
// Over each is a button that cannot be seen, for a tap, the keyboard and a
// screen reader; the ring of the keyboard focus is drawn on the canvas.
let lastLineMove = 0;
const lineTracks = new WeakMap(); // a vehicle's button → its track, read once: [time, x, y, …]
const lineCanvas = () => (panel.hidden ? null : panelBody.querySelector('canvas.line-canvas'));

/** Makes the canvas of the vehicles on the stops of a line as high as the list, at the resolution of the screen (as far as a canvas may be that high). */
function fitLineCanvas(paper) {
  const height = paper.parentNode.offsetHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 16_000 / Math.max(1, height));
  paper.width = Math.round(LINE_CANVAS_PX * dpr);
  paper.height = Math.round(height * dpr);
}

function drawLineVehicles(paper) {
  lastLineMove = performance.now();
  const c = paper.getContext('2d');
  const dpr = paper.width / LINE_CANVAS_PX;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, LINE_CANVAS_PX, paper.height / dpr);
  // (a canvas writes in the direction of the page it is in: a flag says +2 there too)
  c.direction = 'ltr';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const live = delaysLive();
  // (long without an answer, their delays are the last ones known: grey, as the lists' are)
  delaysHeld = staleness() === 1;
  const at = now();
  let focused = null;
  // (the stop the list was opened from: its ring over a vehicle there, which it rings, and under one going by)
  const chosen = paper.parentNode.dataset.chosen?.split(',').map(Number);
  let atChosen = false;
  const mirrored = rightToLeft();
  for (const node of paper.parentNode.querySelectorAll('.line-vehicle')) {
    if (!lineTracks.has(node)) lineTracks.set(node, node.dataset.track ? node.dataset.track.split(',').map(Number) : [0, ...node.dataset.at.split(',').map(Number)]);
    // (one whose known way has ended, its trip over, is not there any more: see "a connection lost")
    const track = lineTracks.get(node);
    const ended = node.dataset.track !== undefined && at > track[track.length - 3];
    if (ended && node === document.activeElement) panel.focus({ preventScroll: true });
    node.hidden = ended;
    if (ended) continue;
    const spot = vehicleSpot(track, at);
    const { y, standing } = spot;
    // (a track counts from the side the list begins at: right to left, from the right edge of this canvas)
    const x = mirrored ? LINE_CANVAS_PX - spot.x : spot.x;
    // (its button where it is: one that cannot be seen may well go by whole pixels)
    node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    const v = { mode: node.dataset.mode, delay: node.dataset.late === undefined ? null : Number(node.dataset.late), label: node.dataset.label };
    c.strokeStyle = '#fff';
    c.fillStyle = vehicleColor(v);
    c.lineWidth = 1.5;
    if (!standing) drawArrow(x, y, VEHICLE_R, Math.PI / 2, c);
    drawDisc(x, y, VEHICLE_R, v, true, c);
    const flag = node.dataset.flag === 'none' ? null : flagOf(v, live);
    const width = flag ? drawFlag(x + VEHICLE_R * 0.55, y - VEHICLE_R - 5, flag, c, mirrored) : 0;
    const there = chosen !== undefined && Math.abs(spot.x - chosen[0]) < 0.05 && Math.abs(y - chosen[1]) < 0.05;
    if (node.matches(':focus-visible')) focused = { x, y, width, there };
    else if (there) atChosen = true;
  }
  // (but not over the ring of the keyboard focus, which is over everything)
  paper.closest('.line-body')?.querySelector('.stop-ring')?.classList.toggle('over', atChosen && !focused?.there);
  // the ring of the keyboard focus last, over all of them: round the whole of its vehicle, its flag inside
  if (focused) {
    const reach = Math.max(19, VEHICLE_R * 0.55 + focused.width + 3);
    roundedBox(mirrored ? focused.x - reach : focused.x - 19, focused.y - 21, 19 + reach, 42, 10, c);
    c.strokeStyle = colors.accent;
    c.lineWidth = 2;
    c.stroke();
  }
}

function frame() {
  framePending = false;
  const paper = lineCanvas();
  if (paper && performance.now() - lastLineMove >= FRAME_MS) drawLineVehicles(paper);
  if (performance.now() - lastDraw >= (drawAsked || settling ? FRAME_MS : quietMs)) draw();
  else nextFrame();
}

/** Asks for the next frame for when it is due: after each draw, and when something has changed. */
function nextFrame() {
  if (framePending) return;
  clearTimeout(frameTimer);
  const ask = () => {
    framePending = true;
    requestAnimationFrame(frame);
  };
  // (the next frame of the map, or of the vehicles on the stops of a line where that is sooner)
  let wait = lastDraw + (drawAsked || settling ? FRAME_MS : quietMs) - performance.now();
  if (lineCanvas()) wait = Math.min(wait, lastLineMove + FRAME_MS - performance.now());
  if (wait > 0) frameTimer = setTimeout(ask, Math.ceil(wait));
  else ask();
}

/** Says that what the canvas shows has changed: drawn with the next frame. */
function askDraw() {
  drawAsked = true;
  nextFrame();
}

// ---------- interaction ----------

/** Whether a bubble lies over something drawn on the map, at a point of it. */
function hiddenByBubble(hit, { x, y } = hit) {
  return !hit.top && state.covers.some(([left, top, w, h]) => x >= left && x <= left + w && y >= top && y <= top + h);
}

/**
 * Which of what is drawn at one spot a tap there takes, the lowest first, as it lies there from the top: a favourite drawn
 * above the vehicles, the vehicles, the names of the lines of a list, the stops of an open connection or a list of them,
 * and the other stops.
 */
const layerOf = (hit) => (hit.above ? -2000 : hit.line ? 500 : hit.raised ? 600 : hit.station ? 1000 : 0);

/** Whether what is drawn on the map is in sight: not under the card, the details, the map's buttons or a bubble. */
function onFreeMap(hit) {
  if (hiddenByBubble(hit)) return false;
  const { x, y } = hit;
  const canvas = map.getCanvas();
  const box = canvas.getBoundingClientRect();
  return document.elementFromPoint(box.left + x, box.top + y) === canvas;
}

/** The way of a list a tap takes that is on none of its names: as the name of its line there, or null (state.waysDrawn). */
function wayHit(point, finger) {
  const { onMap, zoom, at } = state.waysDrawn ?? {};
  // (a bubble lies over the ways)
  if (!onMap?.laid || hiddenByBubble({}, point)) return null;
  const found = nearestOnWays(onMap.laidWays.map((way) => pointsAt(onMap, way, zoom)), at, point, ...(finger ? [VEHICLE_RING_PX, FINGER_PX] : [WAY_REACH_PX]));
  const takes = found && onMap.lines.flatMap((line) => line.ways.flatMap((way, k) => (way === onMap.laidWays[found.k] ? [{ line, connection: line.connections[k] }] : [])))
    .sort((a, b) => onMap.connections.indexOf(a.connection) - onMap.connections.indexOf(b.connection))[0];
  if (!takes) return null;
  const { line, mode, both } = takes.line;
  return { x: found.x, y: found.y, r: 0, line: badgeText(line, mode, drawing(), both), connection: takes.connection };
}

function hitTest(point, { finger = false } = {}) {
  let best = null;
  let bestScore = Infinity;
  for (const hit of [...state.hits, ...state.nameHits]) {
    // Under a bubble nothing can be pointed at but what is in it.
    if (hiddenByBubble(hit, point)) continue;
    let score;
    if (hit.box) {
      // A stop's name: on its letters after a vehicle drawn over them and
      // after a stop's mark (an open stop's name may lie over another's), a
      // lifted favourite's over the vehicles as its mark is; a finger a
      // little beyond them too, 44 px high in all, where nothing is drawn.
      const [x, y, w, h] = hit.box;
      const dx = Math.max(x - point.x, 0, point.x - x - w);
      const dy = Math.max(y - point.y, 0, point.y - y - h);
      if (dx === 0 && dy === 0) score = layerOf(hit) + STOP_HIT_PX;
      else if (finger && dx <= NAME_REACH_PX && dy <= (44 - h) / 2) score = 2000 + Math.hypot(dx, dy);
      else continue;
    } else {
      const d = Math.hypot(hit.x - point.x, hit.y - point.y);
      // (a finger beyond what is drawn, in a vehicle's ring: after every vehicle drawn there and every stop, the nearer
      // edge first, a ring's or a name's)
      const ringed = d > hit.r && finger && hit.ring && d <= hit.ring && onFreeMap(hit);
      if (d > hit.r && !ringed) continue;
      score = ringed ? 2000 + d - hit.r : d + layerOf(hit);
    }
    if (score < bestScore) {
      best = hit;
      bestScore = score;
    }
  }
  // (a way of a list after what is drawn on it, and before what a finger is only near, but for a vehicle)
  return bestScore < 2000 || best?.vehicle ? best : wayHit(point, finger) ?? best;
}

const tooltip = $('tooltip');

function vehicleSummary(v) {
  // (in the smallest form a vehicle comes without where it goes)
  const parts = [v.to ? towards(v.to, v.line) : v.line];
  if (v.delay === null) parts.push(t('delay.none'));
  else parts.push(Math.round(v.delay / 60) === 0 ? t('delay.onTime') : t('delay.minutes', { delay: delayText(v.delay) }));
  return isolatedEach(parts, language).join(' · ');
}

// The tooltip names what the pointer hovers over. A finger does not hover
// (`hovering`, above): its tap arrives as a pointer that moved there, and
// would leave the tooltip standing.
const hideTooltip = () => { tooltip.hidden = true; };
/** The vehicle drawn as zoomed in while a pointer rests on it (see "the peek" in draw), or none. */
function peekAt(id) {
  if (id === state.peek) return;
  state.peek = id;
  askDraw();
}

map.on('mousemove', (event) => {
  // (a display on a wall has nothing to point at: the map tells of the pointer all the same)
  if (FIXED) return;
  const hit = hitTest(event.point);
  const opens = Boolean(hit) && !(hit.line && state.board !== null); // (openHit)
  map.getContainer().classList.toggle('clickable', opens);
  peekAt(hovering.matches && map.getZoom() < LABEL_ZOOM ? hit?.vehicle?.id ?? null : null);
  tooltip.hidden = !opens || !hovering.matches || Boolean(hit.named && !hit.line);
  if (tooltip.hidden) return;
  tooltip.textContent = hit.line ? aimName(hit) : hit.vehicle ? vehicleSummary(hit.vehicle) : hit.station.name;
  // (as wide as style.css has it: the crosshair's may have been narrower)
  tooltip.style.maxWidth = '';
  tooltip.style.whiteSpace = hit.line ? 'normal' : ''; // (several lines, and then when one arrives)
  tooltip.style.transform = `translate(${event.point.x + 14}px, ${event.point.y + 14}px)`;
});
// It goes when the pointer leaves the map, when the map moves away under it,
// and when what it names is chosen: the details say more, and may come to lie
// right where it stood.
map.on('mouseout', () => { hideTooltip(); peekAt(null); });
map.on('movestart', () => { hideTooltip(); peekAt(null); });

// (whether the last press on the map was a finger's: its tap reaches a little past what is drawn, VEHICLE_RING_PX)
let fingerOnMap = false;
// A tap on the map where nothing is closes what is open, but only once no
// second tap can come close by: a double tap zooms the map in, as + does,
// and what is open stays open, a vehicle kept in sight as it was (#414).
// So does a tap and then a drag, which zooms as well. Not either where
// something else was opened or closed meanwhile, nor after a tap on what
// is open, nor after a press on the details, the header card or the card
// that points to what is open: those are about what is open, and the
// details' grip would close under a finger that drags it. A press further
// off on the map leaves the close to come, so that the card does not
// change under that finger (on a phone the header card unfolds as the
// details close), and a drag goes on as the details close.
let tapClose = null; // { timer, at, moves } while the close of a tap waits
let secondTap = false; // (the last press on the map is the second of a double tap: its click is the map's to zoom)
function settleTap(close) {
  const waiting = tapClose;
  clearTimeout(waiting?.timer);
  tapClose = null;
  if (close && waiting && state.moves === waiting.moves) closePanel();
}
$('map').addEventListener('pointerdown', (event) => {
  fingerOnMap = event.pointerType === 'touch';
  const box = map.getContainer().getBoundingClientRect();
  secondTap = Boolean(tapClose) && Math.hypot(event.clientX - box.left - tapClose.at.x, event.clientY - box.top - tapClose.at.y) < DOUBLE_TAP_PX;
  if (secondTap) settleTap(false);
}, true);
document.addEventListener('pointerdown', (event) => {
  if (tapClose && (!$('map').contains(event.target) || event.target.closest('.pointer'))) settleTap(false);
}, true);
map.on('click', (event) => {
  // (the tap that folds the unfolded card does only that: see "the card while details are open"; one that shuts the
  // search with a screen's keyboard up never comes here, see fitSearchDrop)
  // (by when the finger did it: on a busy phone the page hears of it later)
  if (FIXED || event.originalEvent.timeStamp - cardFoldedAt < 700) return;
  hideTooltip();
  if (secondTap) return;
  const hit = hitTest(event.point, { finger: fingerOnMap });
  settleTap(false);
  if (hit) openHit(hit);
  else if (panel.hidden) closePanel();
  // (nor does it take away what is being typed where one asks where to go: that has its own ways out)
  else if (!state.asking) tapClose = { at: event.point, moves: state.moves, timer: setTimeout(settleTap, fingerOnMap ? DOUBLE_TAP_MS : DOUBLE_CLICK_MS, true) };
});

/** Opens what a tap or Enter at the crosshair hits (hitTest): the trip of a vehicle, the departures of a stop, the next connection with a line of a list. */
function openHit(hit) {
  if (hit.line) {
    // (as its row, which on a board is read and not tapped)
    if (state.board !== null) return false;
    openConnection(connectionKey(hit.connection));
    return true;
  }
  if (hit.vehicle) {
    // (the vehicle of the trip open already, loaded: kept in sight again, its details as they are, scrolled where they are)
    const open = state.selection;
    if (open?.type === 'trip' && open.id === hit.vehicle.id && open.loaded && !open.failing && !panel.hidden) {
      keepInSight(open, true);
      return true;
    }
    select('trip', hit.vehicle.id, { hint: { line: hit.vehicle.line, mode: hit.vehicle.mode, to: hit.vehicle.to } });
    // (it is on the map, and kept in sight there from now: the details that open push it back from under them, glideToChosen)
    keepInSight(state.selection, true);
    return true;
  }
  // (the stops of a board are open already, the one it is of and its further stops)
  if (onBoard(hit.station)) return false;
  if (backToAsked(hit.station)) return true;
  if (!hit.station.id) {
    // (a favourite whose stop is not loaded: by its address, which takes a moment)
    clearOfSheet(hit.y);
    return openFavouriteStop(hit.station);
  }
  select('station', hit.station.id, { hint: { name: hit.station.name } });
  // (what was tapped is not to end up under its own details)
  clearOfSheet(hit.y);
  return true;
}

// ---------- the crosshair ----------

// The map with the keyboard shows a crosshair (style.css), in the middle of
// the map that the card and the details leave free, as a line is fitted
// into view there (clearOfCards); a sheet that leaves too little of it
// comes down for it. The arrow keys move the map under it, and + and − zoom
// around it (zoomKey: the map's own keys zoom around the middle of all of
// it). What lies in its open middle is what a tap there opens (hitTest),
// shown as for a mouse resting there: the tooltip beside it, a dot drawn as
// zoomed in. Once named, it stays the aim while it is inside, so that what
// passes by does not take its place; and it is said for a screen reader once
// it has rested there for a moment with the map still, a vehicle in the
// words of a line's vehicles. Enter opens it, and the keyboard goes into its
// details; when they close, the keyboard comes back to the map, and what it
// opened lies under the crosshair again.
const cross = {
  point: { x: 0, y: 0 }, // where it is on the map, in px
  free: { top: 0, bottom: 0, left: 0, right: 0 }, // how far the free map is from the edges of the map (clearOfCards)
  covered: false, // whether that is no free map at all, the window too small for one (freeMap): no tooltip over the details then
  edges: { top: 0, bottom: 0, left: 0, right: 0 }, // where the free map ends, in px of the map: the tooltip stays inside them
  placed: false, // whether it is placed for the keyboard on the map now (placeCross), until that leaves (dropAim)
  settle: null, // what Enter opened, back under it: its mark brought onto it with the next frame (aimCross), { key, until }
  step: null, // what a step of the arrow keys goes for: the aim while it comes (stepKey), { key, until }
  holdR: 0, // how far from the crosshair what a step aimed at stays the aim: a moving one while it still touches the crosshair
  seen: new Set(), // what the arrows have aimed at on the spot under the crosshair, of several drawn there (stepKey)
  keepUntil: 0, // until when what was just aimed at, by a step or coming back, moves with the crosshair (placeCross)
  hushed: null, // what Escape put the tooltip away for, until the aim changes: its key, or '' for no aim
  view: { x: 0, y: 0 }, // the size of the map it was placed for: when that changes, MapLibre keeps its middle (placeCross)
  aim: null, // the hit it aims at, while the map has the keyboard
  said: null, // the key of what was said of it last (hitKey)
  timer: null, // until it is said
  opened: null, // what Enter opened, to have it under the crosshair as its details close: { vehicle: id } or { station }
  notice: null, // what shows beside it for a moment after an Enter, in place of the aim: { text, until } (performance.now)
  mouse: false, // a mouse moving over the map has the tooltip and the zoomed-in dot, until a key is pressed
};

/** Whether the keyboard is on the map: its frame and crosshair show then (style.css). */
const keysOnMap = () => !FIXED && document.activeElement === map.getCanvas() && map.getCanvas().matches(':focus-visible');

/** What a hit is, the same from frame to frame. */
const hitKey = (hit) => (!hit ? null : hit.line ? `line ${hit.line}` : hit.vehicle ? `vehicle ${hit.vehicle.id}` : `stop ${hit.station.id ?? `${hit.station.name} ${hit.station.lat} ${hit.station.lon}`}`);

/**
 * The crosshair where the keyboard on the map has it, or gone with it; with
 * room made for it as the keyboard comes onto the map (arrived), and not as
 * the card or a sheet changes later, which may be the visitor's own doing.
 */
function placeCross(arrived = false) {
  if (!keysOnMap()) {
    showMapKeys(false);
    dropAim();
    return;
  }
  if (arrived) roomForCross();
  const was = cross.placed ? cross.point : null;
  // (where the map has changed its size since, MapLibre kept its middle: what is on it moved by half the change)
  const grown = was ? { x: viewSize.x - cross.view.x, y: viewSize.y - cross.view.y } : { x: 0, y: 0 };
  cross.view = { ...viewSize };
  // (the map's buttons where the details now leave them: as details close, they still stand beside them until their own
  // observer moves them back, after this one)
  clearMapButtons();
  showMapKeys(true);
  let room = crossRoom();
  // (where the crosshair lacks room of its own, as in a short window, the keys give way to it, which leaves it more: the
  // crosshair is what the keyboard on the map needs)
  if (room.covered && keysTop() !== null) {
    mapKeys.classList.add('gave-way');
    room = crossRoom();
  }
  cross.free = room.padding;
  cross.covered = room.covered;
  cross.edges = room.edges ?? edgesOf(room.padding);
  cross.point = {
    x: cross.free.left + (viewSize.x - cross.free.left - cross.free.right) / 2,
    y: cross.free.top + (viewSize.y - cross.free.top - cross.free.bottom) / 2,
  };
  map.getContainer().style.setProperty('--cross-x', `${Math.round(cross.point.x)}px`);
  map.getContainer().style.setProperty('--cross-y', `${Math.round(cross.point.y)}px`);
  const dx = was ? cross.point.x - was.x - grown.x / 2 : 0;
  const dy = was ? cross.point.y - was.y - grown.y / 2 : 0;
  if (Math.hypot(dx, dy) > 1) {
    cross.step = null;
    // (what lies under it stays there as the map changes its size, aimed at or not; and what was just aimed at, as the
    // card or a sheet moves the crosshair)
    if (grown.x || grown.y || ((cross.aim || cross.settle) && performance.now() < cross.keepUntil)) map.panBy([-dx, -dy], { duration: 0 });
    // (else what lies under it now, with the hits of the last frame: the map has not moved)
    else {
      cross.placed = true;
      aimCross();
    }
  }
  cross.placed = true;
  askDraw();
}

/**
 * Room for the crosshair on a phone, where the card and a sheet leave the map
 * none that fits it (freeMap): an unfolded card folds, as a tap on the map
 * folds it, and where that is not enough the sheet comes down to the highest
 * of its heights that leaves the room, else its lowest, as one rises for what
 * in its list gets the keyboard (sheetFor). Never while a hand moves the card
 * or the sheet. (On a wide screen the crosshair finds its room itself:
 * crossRoom.)
 */
function roomForCross() {
  if (!narrowScreen.matches || panel.hidden || state.board !== null || freeMap().fits) return;
  if (panel.classList.contains('dragging') || $('controls').classList.contains('dragging')) return;
  if (card.unfolded) {
    card.unfolded = false;
    showFold();
    if (freeMap().fits) return;
  }
  const heights = sheetHeights();
  const fitting = heights.filter((height) => freeMap(height).fits);
  restSheet(fitting.length ? Math.max(...fitting) : heights[0]);
}

/**
 * Where the crosshair goes: the map the card and the details leave free
 * (freeMap); else, on a wide screen too low for that, the strip below the
 * card, beside the details, clear of the map's buttons and above the map's
 * credits, with small margins; covered where even that is too small for it,
 * though it is put there all the same (no tooltip then, and it is said).
 */
function crossRoom() {
  const free = freeMap();
  // (the settings, open over the map, count with the card: the crosshair below them)
  const bubble = $('settings').hidden ? null : $('settings').getBoundingClientRect();
  // (and the keys of the map at its foot: the crosshair above them)
  const keys = keysTop();
  const aboveKeys = (padding) => (keys === null ? padding : { ...padding, bottom: Math.max(padding.bottom, viewSize.y - keys + 8) });
  if (narrowScreen.matches) {
    let padding = aboveKeys({ ...free.padding, top: Math.max(free.padding.top, bubble ? bubble.bottom + 24 : 0) });
    // (above the map's credits, which take lines of their own on a phone)
    const credits = map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.getBoundingClientRect();
    if (credits?.height) padding.bottom = Math.max(padding.bottom, viewSize.y - credits.top + 8);
    // (and clear of the banner, which stands in the middle of a narrow screen: on whichever side of it leaves more of the
    // free map, below it where the details are closed, above it where it stands on a sheet)
    const banner = $('banner').hidden ? null : $('banner').getBoundingClientRect();
    if (banner && banner.bottom > padding.top && banner.top < viewSize.y - padding.bottom) {
      const below = { ...padding, top: banner.bottom + 24 };
      const above = { ...padding, bottom: viewSize.y - banner.top + 24 };
      padding = viewSize.y - below.top - below.bottom >= viewSize.y - above.top - above.bottom ? below : above;
    }
    const covered = !free.fits || viewSize.y - padding.top - padding.bottom < CROSS_PX;
    return { padding, covered };
  }
  // (the settings beside the card, on the side of the map's middle: clear of the crosshair there)
  const middle = free.padding.left + (viewSize.x - free.padding.left - free.padding.right) / 2;
  if (free.fits && (!bubble || (rightToLeft() ? bubble.left > middle + CROSS_PX : bubble.right < middle - CROSS_PX))) {
    const padding = aboveKeys(free.padding);
    if (viewSize.y - padding.top - padding.bottom >= CROSS_PX) return { padding, covered: false };
  }
  const margin = 8;
  const card = $('controls').getBoundingClientRect();
  const over = !panel.hidden && state.board === null;
  const buttons = [...map.getContainer().querySelectorAll('.maplibregl-ctrl-bottom-right > .maplibregl-ctrl-group')]
    .map((group) => group.getBoundingClientRect()).filter((box) => box.width > 0);
  // (the details on the side they lie on: right to left that of the map's left edge, its buttons on the right all the same)
  const details = over ? panel.getBoundingClientRect() : null;
  const left = details && rightToLeft() ? details.right : 0;
  const right = Math.min(details && !rightToLeft() ? details.left : viewSize.x, ...buttons.map((box) => box.left));
  const credits = map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.getBoundingClientRect();
  const bottom = Math.min(credits && credits.width > 0 && credits.left < right ? credits.top : viewSize.y, keys ?? Infinity);
  const padding = { top: Math.max(card.bottom, bubble?.bottom ?? 0) + margin, bottom: viewSize.y - bottom + margin, left: left + margin, right: viewSize.x - right + margin };
  const width = viewSize.x - padding.left - padding.right;
  const height = viewSize.y - padding.top - padding.bottom;
  if (width >= CROSS_PX && height >= CROSS_PX) return { padding, covered: false, edges: { top: padding.top - margin, bottom, left, right } };
  return { padding: width > 0 && height > 0 ? padding : free.padding, covered: true };
}
// (how big the crosshair is, style.css)
const CROSS_PX = 48;

/**
 * Where the free map ends for the tooltip beside the crosshair: the margins
 * that keep a line clear of the cards (clearOfCards) taken back to a few px,
 * and short of the map's credits and buttons where they reach into it.
 */
function edgesOf(padding) {
  const back = (narrowScreen.matches ? 24 : 40) - 8;
  const edges = { top: padding.top - back, bottom: viewSize.y - padding.bottom + back, left: padding.left - back, right: viewSize.x - padding.right + back };
  const credits = map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.getBoundingClientRect();
  if (credits?.width && credits.left < edges.right && credits.right > edges.left) edges.bottom = Math.min(edges.bottom, credits.top - 4);
  const keys = keysTop();
  if (keys !== null) edges.bottom = Math.min(edges.bottom, keys - 4);
  // (on a narrow screen on the side of the banner in its middle that the crosshair is on: crossRoom)
  if (narrowScreen.matches && !$('banner').hidden) {
    const banner = $('banner').getBoundingClientRect();
    if (padding.top >= banner.bottom) edges.top = Math.max(edges.top, banner.bottom + 4);
    else edges.bottom = Math.min(edges.bottom, banner.top - 4);
  }
  for (const group of map.getContainer().querySelectorAll('.maplibregl-ctrl-bottom-right > .maplibregl-ctrl-group')) {
    const box = group.getBoundingClientRect();
    if (box.width && box.top < edges.bottom && box.bottom > edges.top) edges.right = Math.min(edges.right, box.left - 4);
  }
  return edges;
}

// The keys of the map in sight while it has the keyboard: at its foot as
// the page's other notes (placeBubble), which give way to it meanwhile
// (style.css), and below the crosshair, whose free map ends above them
// (crossRoom). A screen reader hears them as the map's description
// (map-keys), not twice.
const mapKeys = el('p', { class: 'tip map-keys', 'aria-hidden': 'true' });
mapKeys.hidden = true;
document.body.append(mapKeys);

/** The keys of the map shown and placed while the keyboard is on it (placeCross), or hidden. */
function showMapKeys(shown) {
  if (!shown) {
    mapKeys.hidden = true;
    return;
  }
  if (!mapKeys.firstChild) {
    const caps = (keys, props = {}) => keys.map((key) => el('kbd', { ...props, text: key }));
    // (a line breaks after the arrows, and those that turn the map, only: zooming and opening go together)
    mapKeys.append(
      el('span', { class: 'keys' }, [...caps(['←'], { class: 'arrow side' }), ...caps(['↑', '↓'], { class: 'arrow' }), ...caps(['→'], { class: 'arrow side' }), el('span', { text: t('map.keysMove') })]),
      el('span', { class: 'keys turn' }, [el('kbd', {}, [icon(mdiAppleKeyboardShift)]), ...caps(['←', '→'], { class: 'arrow side' }), el('span', { text: t('map.keysTurn') })]),
      el('span', { class: 'rest' }, [
        el('span', { class: 'keys' }, [...caps(['+', '−']), el('span', { text: t('map.keysZoom') })]),
        el('span', { class: 'keys' }, [...caps([t('map.keyEnter')]), el('span', { text: t('map.keysOpen') })]),
      ]),
    );
  }
  mapKeys.querySelector('.turn').hidden = !turnable;
  mapKeys.hidden = false;
  mapKeys.classList.remove('gave-way');
  if (state.board === null) placeBubble(mapKeys, { settled: true });
  else {
    // (beside a board, at the foot of the map it leaves, above its credits, in the middle beside its buttons: placeBubble
    // measures from the foot of the window)
    mapKeys.style.left = '';
    mapKeys.style.maxWidth = '';
    mapKeys.style.visibility = '';
    const box = map.getContainer().getBoundingClientRect();
    const credits = map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.getBoundingClientRect();
    mapKeys.style.bottom = `${document.documentElement.clientHeight - (credits?.height ? Math.min(box.bottom, credits.top) : box.bottom) + 10}px`;
    besideMapButtons(mapKeys);
  }
  const meets = (one, other) => one.top < other.bottom && one.bottom > other.top && one.left < other.right && one.right > other.left;
  // (above the banner where that stands at the foot of the map as well: what it says the visitor has to know)
  if (!$('banner').hidden) {
    const banner = $('banner').getBoundingClientRect();
    if (meets(banner, mapKeys.getBoundingClientRect())) mapKeys.style.bottom = `${document.documentElement.clientHeight - banner.top + 8}px`;
  }
  // (and where the cards leave them no room, in a short window, they give way, as to the crosshair: not half under them)
  if (mapKeys.style.visibility === 'hidden' || meets($('controls').getBoundingClientRect(), mapKeys.getBoundingClientRect())) mapKeys.classList.add('gave-way');
}

/** Where the keys of the map begin, in px of the map, while they are seen; else null. */
function keysTop() {
  if (mapKeys.hidden || mapKeys.classList.contains('gave-way') || mapKeys.style.visibility === 'hidden') return null;
  return mapKeys.getBoundingClientRect().top - map.getContainer().getBoundingClientRect().top;
}

/** No aim, and nothing said of it: the keyboard has left the map. */
function dropAim() {
  cross.placed = false;
  cross.step = null;
  cross.holdR = 0;
  cross.hushed = null;
  cross.seen.clear();
  if (!cross.aim && !cross.notice && !$('map-said').textContent) return;
  cross.aim = null;
  cross.said = null;
  cross.notice = null;
  clearTimeout(cross.timer);
  $('map-said').textContent = '';
  if (!cross.mouse) {
    hideTooltip();
    peekAt(null);
  }
}

/** What the crosshair aims at, once a frame has its hits (draw): what it named while that is inside, else what is there now. */
function aimCross() {
  const at = cross.point;
  // (what Enter opened, back from its details: its mark, nearest of its places, onto the crosshair, once)
  if (cross.settle) {
    const { settle } = cross;
    const mark = performance.now() < settle.until && state.hits.filter((hit) => hitKey(hit) === settle.key)
      .sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y))[0];
    cross.settle = null;
    if (mark && Math.hypot(mark.x - at.x, mark.y - at.y) < 120) {
      // (it is the aim again, held while it is inside the crosshair as after a step, and said as soon: not a vehicle within
      // reach that a tap there would take first)
      cross.aim = mark;
      cross.holdR = mark.vehicle ? CROSS_PX / 2 + mark.r : 0;
      if (Math.hypot(mark.x - at.x, mark.y - at.y) > 1) map.panBy([mark.x - at.x, mark.y - at.y], { duration: 0 });
      clearTimeout(cross.timer);
      cross.timer = setTimeout(sayAim, STEP_SAID_MS);
      if (Math.hypot(mark.x - at.x, mark.y - at.y) > 1) return;
    }
  }
  const key = hitKey(cross.aim);
  // (the nearest mark of what it aims at: held while it is inside, while a step brings it there, or as wide as that step said)
  const mine = key && state.hits.filter((hit) => hitKey(hit) === key)
    .sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y))[0];
  const coming = cross.step?.key === key && performance.now() < cross.step.until;
  const held = mine && (coming || Math.hypot(mine.x - at.x, mine.y - at.y) <= Math.max(mine.r, cross.holdR)) ? mine : null;
  const hit = held || hitTest(at);
  if (hitKey(hit) !== key) {
    cross.step = null;
    cross.holdR = 0;
    cross.seen.clear();
    clearTimeout(cross.timer);
    // (a notice of the last Enter is not true of what it has come onto; a tooltip put away is back for what is new)
    if (hit) cross.notice = null;
    cross.hushed = null;
    if (!hit) cross.said = null;
    else if (!map.isMoving()) cross.timer = setTimeout(sayAim, AIM_SAID_MS);
  }
  cross.aim = hit;
  showAim();
}

// (how long the crosshair rests on something before it is said)
const AIM_SAID_MS = 1000;

/** The aim beside the crosshair, as a mouse resting there has it: the tooltip and the dot drawn as zoomed in. */
function showAim() {
  if (cross.mouse) return;
  const { aim } = cross;
  peekAt(aim?.vehicle && map.getZoom() < LABEL_ZOOM ? aim.vehicle.id : null);
  const notice = cross.notice && performance.now() < cross.notice.until ? cross.notice.text : null;
  // (put away by Escape, until the aim changes)
  if (cross.hushed !== null && cross.hushed === (hitKey(aim) ?? '')) {
    hideTooltip();
    return;
  }
  // (not while the map moves under it, not a stop whose name the map writes already where a tap there opens it anyway, nor
  // a line of a list beside a board, where it opens nothing, and not over the details where the window leaves no free map: said all the same)
  const unseen = aim?.named && hitKey(hitTest(cross.point)) !== hitKey(aim);
  const text = cross.covered ? null : notice ?? (!aim || map.isMoving() ? null : aim.line ? (state.board === null ? aimName(aim) : null) : aim.named && !unseen ? null : aim.vehicle ? vehicleSummary(aim.vehicle) : aim.station.name);
  if (!text) {
    hideTooltip();
    return;
  }
  if (tooltip.hidden || tooltip.textContent !== text) {
    tooltip.textContent = text;
    tooltip.hidden = false;
  }
  // (beside the end of its right arm, or of its left one where the free map ends too soon on the right, or below or above
  // it where neither side has the room, as on a phone; inside the free map's own edges)
  const at = cross.point;
  const { top, bottom, left, right } = cross.edges;
  tooltip.style.whiteSpace = aim?.line ? 'normal' : '';
  tooltip.style.maxWidth = `${Math.max(0, Math.min(320, right - left))}px`;
  const width = tooltip.offsetWidth;
  const height = tooltip.offsetHeight;
  const gap = 28; // (past the end of an arm, 24 px from its middle)
  const below = at.y + gap + height <= bottom;
  const above = at.y - gap - height >= top;
  let x;
  let y;
  if (at.x + gap + width <= right) [x, y] = [at.x + gap, at.y - height / 2];
  else if (at.x - gap - width >= left) [x, y] = [at.x - gap - width, at.y - height / 2];
  else if (below || above) [x, y] = [Math.min(Math.max(at.x - width / 2, left), right - width), below ? at.y + gap : at.y - gap - height];
  // (none where neither beside it nor below or above it is free map, or where it would leave the screen: said all the same)
  if (x === undefined || x < 0 || y < 0 || y + height > viewSize.y) {
    hideTooltip();
    return;
  }
  tooltip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

/** Says what the crosshair aims at, once, where it still does and the map is still. */
function sayAim() {
  const { aim } = cross;
  if (!keysOnMap() || !aim || map.isMoving() || hitKey(aim) === cross.said) return;
  cross.said = hitKey(aim);
  sayOnMap(aimName(aim), cross.said);
}

/** A notice beside the crosshair for a moment (two seconds), said as well. */
function noticeOnMap(text) {
  cross.notice = { text, until: performance.now() + 2000 };
  cross.hushed = null;
  sayOnMap(text);
  showAim();
  setTimeout(() => {
    if (cross.notice && performance.now() >= cross.notice.until) {
      cross.notice = null;
      showAim();
    }
  }, 2000);
}

/** A line about the map for a screen reader: emptied first, so that the same line again is said again; of an aim, only while it still is. */
function sayOnMap(text, key) {
  const line = $('map-said');
  line.textContent = '';
  setTimeout(() => {
    if (keysOnMap() && (key === undefined || hitKey(cross.aim) === key)) line.textContent = text;
  });
}

/** What the crosshair aims at, in words: a stop, a vehicle as a line's vehicles are named (panel.js), or the connection that the name of a line opens. */
function aimName(hit) {
  if (hit.line) return state.board === null ? connectionInShort(hit.connection, connectionsShown(state.selection.data, now()), drawing()) : hit.line;
  if (hit.station) return t('map.aimStop', { name: hit.station.name });
  const v = hit.vehicle;
  // (its delay only while the page has it as it is: not once the connection has been lost for a while, see "a connection lost")
  const fresh = realtimeState() === 'live' && staleness() === 0;
  return vehicleName({ name: v.line, mode: v.mode }, { to: v.to, delay: fresh ? v.delay : null }, drawing());
}

/** Whether these details are the ones Enter on the map opened (cross.opened): a stop also by its place, as favourites are. */
function openedByCross(selection) {
  const { opened } = cross;
  if (!opened || !selection) return false;
  if (opened.vehicle) return selection.type === 'trip' && selection.id === opened.vehicle;
  if (selection.type !== 'station') return false;
  if (opened.station.id && selection.id === opened.station.id) return true;
  // (opened again by its address, as the way back does, or as a favourite without its stop loaded: by its name and place)
  const at = selection.data ?? selection.at;
  return Boolean(at?.name && Number.isFinite(at.lat) && Number.isFinite(at.lon) && sameStop(opened.station, at));
}

/**
 * + and − zoom around the crosshair, as the map's own keys zoom around the
 * middle of all of it (MapLibre listens on the canvas's container, after the
 * canvas, and does not hear them then): by one level, by two with Shift.
 */
function zoomKey(event) {
  const by = { 61: 1, 107: 1, 171: 1, 187: 1, 189: -1, 109: -1, 173: -1 }[event.keyCode];
  if (!by || event.altKey || event.ctrlKey || event.metaKey || !keysOnMap()) return false;
  event.preventDefault();
  event.stopPropagation();
  cross.step = null;
  // (as MapLibre's own keys go: from the zoom it is at, as far as the map's snap allows, easing out)
  const snap = map.getZoomSnap?.() ?? 0;
  const wanted = map.getZoom() + by * (event.shiftKey ? 2 : 1);
  const zoom = snap ? Math.round(wanted / snap) * snap : wanted;
  map.easeTo({ zoom, around: map.unproject([cross.point.x, cross.point.y]), duration: 300, easing: (t) => t * (2 - t), easeId: 'keyboardHandler' }, { originalEvent: event });
  return true;
}

/**
 * Shift and the arrow keys to the left and right turn the map around the
 * crosshair (#418), from one multiple of TURN_KEY_DEG to the next, so that as
 * many presses back have north up again.
 */
function turnKey(event) {
  const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!by || !event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || !turnable || !keysOnMap()) return false;
  event.preventDefault();
  event.stopPropagation();
  cross.step = null;
  // (held down, the key turns it on as each turn has ended)
  if (event.repeat && keyTurn !== null && performance.now() < keyTurn.until) return true;
  // (a press while the last one still turns it goes on from where that ends)
  const from = keyTurn !== null && performance.now() < keyTurn.until ? keyTurn.bearing : map.getBearing();
  keyTurn = { bearing: (Math.round(from / TURN_KEY_DEG) + by) * TURN_KEY_DEG, until: performance.now() + TURN_MS };
  map.easeTo({ bearing: keyTurn.bearing, around: map.unproject([cross.point.x, cross.point.y]), duration: TURN_MS, easing: (t) => t * (2 - t) }, { originalEvent: event });
  return true;
}
let keyTurn = null; // the turn of the last press: { bearing it ends at, until }

map.getCanvas().addEventListener('focus', () => {
  // (come by the keyboard, the input used last: the tooltip is the crosshair's, where a mouse rests on the map)
  if (keysOnMap()) {
    cross.mouse = false;
    // (the settings, open over the map, close as the keyboard comes onto it, as they do at a touch beside them)
    if (!settings.hidden) showSettings(false);
  }
  placeCross(true);
  // (back from the details Enter opened, as they closed: with what it opened under the crosshair again, where it still is)
  const { opened } = cross;
  cross.opened = null;
  if (!opened || !keysOnMap() || !panel.hidden) return;
  const where = opened.vehicle ? state.vehicles.get(opened.vehicle) : { lat: opened.at.lat, lon: opened.at.lng };
  if (!Number.isFinite(where?.lat) || !Number.isFinite(where?.lon)) return;
  map.easeTo({ center: [where.lon, where.lat], offset: [cross.point.x - viewSize.x / 2, cross.point.y - viewSize.y / 2], duration: 0 });
  // (where its mark is drawn beside its place, as a stop of several places or a vehicle beside others: that, with the next frame)
  cross.settle = { key: opened.key, until: performance.now() + 1000 };
  cross.keepUntil = performance.now() + 600;
});
map.getCanvas().addEventListener('blur', () => placeCross());
// (the way to the map for the keyboard, the first stop of the Tab key: the keyboard onto it, its crosshair placed by its
// focus as by a Tab)
$('skip-map').addEventListener('click', (event) => {
  event.preventDefault();
  map.getCanvas().focus();
});
map.getCanvas().addEventListener('keydown', (event) => {
  // (a tooltip showing before this key, not one this key brings: Escape)
  const shown = !tooltip.hidden;
  // (the input used last has the tooltip: a key, after the mouse)
  cross.mouse = false;
  // (a click's focus becomes the keyboard's with its first key: the crosshair is placed then, and aims, before the key acts)
  if (keysOnMap() && !cross.placed && event.key !== 'Tab') {
    // (room made only for a key that acts on the map: not for Shift alone, as before a drag, nor for Escape)
    placeCross(!['Shift', 'Control', 'Alt', 'Meta', 'Escape'].includes(event.key));
    aimCross();
    // (Enter then shows the crosshair and what it aims at: what was not in sight is not opened; the next Enter opens it)
    if (event.key === 'Enter') {
      event.preventDefault();
      return;
    }
  }
  if (zoomKey(event) || turnKey(event) || stepKey(event)) return;
  // (Escape with nothing open puts the tooltip away, until the crosshair aims at something else, WCAG 1.4.13; what is open
  // Escape closes, see "the way back")
  if (event.key === 'Escape' && !state.selection && keysOnMap()) {
    // (what is on top first: a tooltip showing goes, and not the display mode as well, which the next Escape leaves)
    if (shown) event.stopPropagation();
    cross.hushed = hitKey(cross.aim) ?? '';
    cross.notice = null;
    hideTooltip();
    return;
  }
  if (event.key !== 'Enter' || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !keysOnMap()) return;
  event.preventDefault();
  const hit = cross.aim;
  if (!hit) {
    // (nothing changes: what is open stays open; it says so, beside the crosshair for a moment and for a screen reader)
    noticeOnMap(t('map.nothing'));
    return;
  }
  // (the place of the mark aimed at, before what opens moves the map: at once where motion is reduced, clearOfSheet)
  const markAt = hit.station ? map.unproject([hit.x, hit.y]) : null;
  const opening = openHit(hit);
  if (!opening) {
    // (a stop of the board is open already: the keyboard goes onto the board, its details)
    panel.focus({ preventScroll: true });
    return;
  }
  cross.opened = hit.line ? null : { ...(hit.vehicle ? { vehicle: hit.vehicle.id } : { station: hit.station, at: markAt }), key: hitKey(hit) };
  // (into the details, as from the search; they give it back to the map when they close, also where they took the place
  // of others: closePanel. A favourite without its stop loaded opens by its address: once it has, if the keyboard waited.)
  const intoDetails = () => {
    if (panel.hidden) return;
    panelOpener = map.getCanvas();
    if (!panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
  };
  if (opening instanceof Promise) {
    opening.then((opened) => {
      if (opened !== true) cross.opened = null;
      // (null: the visitor has gone elsewhere meanwhile)
      if (opened === null || !keysOnMap()) return;
      if (opened) intoDetails();
      else {
        cross.opened = null;
        noticeOnMap(t('status.noConnection'));
      }
    });
  } else intoDetails();
});
// (a mouse moving over the map has the tooltip, until a key is pressed or it has left)
map.getCanvasContainer().addEventListener('pointermove', (event) => {
  if (event.pointerType === 'mouse') cross.mouse = true;
});
map.getCanvasContainer().addEventListener('pointerleave', (event) => {
  if (event.pointerType !== 'mouse') return;
  cross.mouse = false;
  askDraw();
});
map.on('movestart', () => {
  // (not the saying of what a step goes for, as its own glide begins: STEP_SAID_MS)
  if (!cross.step) clearTimeout(cross.timer);
  cross.notice = null;
});
map.on('moveend', () => {
  if (!keysOnMap()) return;
  // (the tooltip beside it again at once, not with the next quiet frame)
  askDraw();
  if (!cross.step && cross.aim && hitKey(cross.aim) !== cross.said) cross.timer = setTimeout(sayAim, AIM_SAID_MS);
});

// (a step of the map's own arrow keys, MapLibre's: as far ahead as the crosshair looks for the next mark, stepKey)
const STEP_PX = 100;

/**
 * The arrow keys with the crosshair go from mark to mark, a press at a time:
 * where one lies ahead of it within a step of the map's own keys, in the way
 * of the key (a twelfth of a turn either side), the map brings the nearest
 * straight ahead under it, and it is the aim at once, held while it comes
 * and a little longer for a moving one, and said once it rests. Where none
 * does, a key held down, and below the zoom of the labels, where marks are
 * dots too many to go between, the map's own keys move it by their step. So
 * every mark can be aimed at, and the map travels as without the crosshair
 * (what a bubble covers only by the bubble, as for a tap: hitTest).
 */
function stepKey(event) {
  const way = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[event.key];
  if (!way || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !keysOnMap()) return false;
  // (the map's own step: what a step went for is no longer coming)
  if (event.repeat || map.getZoom() < LABEL_ZOOM) {
    cross.step = null;
    return false;
  }
  const at = cross.point;
  const aimed = hitKey(cross.aim);
  // (from where a step still under way is going: a quick second press goes on to the next one)
  const from = cross.step?.key === aimed && performance.now() < cross.step.until && cross.aim ? cross.aim : at;
  // (several drawn on the spot under the crosshair, as a train standing on its stop: the next of them, in the order a tap
  // there takes them, before moving on)
  const onSpot = (spot, hit) => !hiddenByBubble(hit) && Math.hypot(hit.x - spot.x, hit.y - spot.y) < 6;
  if (aimed) {
    cross.seen.add(aimed);
    const stacked = state.hits.filter((hit) => onSpot(at, hit) && !cross.seen.has(hitKey(hit))).sort((a, b) => layerOf(a) - layerOf(b))[0];
    if (stacked) {
      event.preventDefault();
      event.stopPropagation();
      aimStep(stacked);
      // (it is on the spot already: nothing is coming)
      cross.step = null;
      return true;
    }
  }
  let next = null;
  let best = Infinity;
  for (const hit of state.hits) {
    if (hiddenByBubble(hit) || (aimed && hitKey(hit) === aimed)) continue;
    const along = (hit.x - from.x) * way[0] + (hit.y - from.y) * way[1];
    const across = Math.abs((hit.x - from.x) * way[1] - (hit.y - from.y) * way[0]);
    if (along < 6 || along > STEP_PX || across > 0.58 * along) continue;
    const score = along + 2 * across;
    if (score < best) {
      next = hit;
      best = score;
    }
  }
  if (!next) {
    cross.step = null;
    return false;
  }
  event.preventDefault();
  event.stopPropagation();
  // (of several drawn on that spot, the one a tap there opens first: hitTest)
  const target = state.hits.filter((hit) => onSpot(next, hit)).sort((a, b) => layerOf(a) - layerOf(b))[0] ?? next;
  cross.seen.clear();
  aimStep(target);
  map.panBy([next.x - at.x, next.y - at.y], { duration: 150 }, { originalEvent: event });
  // (held while it comes: until its glide has ended, at once where motion is reduced)
  const step = cross.step;
  if (!map.isMoving()) cross.step = null;
  // (and said then, where its saying was due while it still glided: on slow frames)
  else map.once('moveend', () => {
    if (cross.step !== step) return;
    cross.step = null;
    if (performance.now() >= step.sayAt) sayAim();
  });
  return true;
}

// (how soon what a step of the arrows went for is said: once its glide has ended, and a quick run of presses says only the
// last; what comes under the crosshair by itself is said after it has rested there, AIM_SAID_MS)
const STEP_SAID_MS = 450;

/** What a step of the arrows goes for is the aim at once: held while it comes, and while it is inside the crosshair. */
function aimStep(hit) {
  cross.aim = hit;
  cross.hushed = null;
  cross.step = { key: hitKey(hit), until: performance.now() + 400 };
  cross.holdR = hit.vehicle ? CROSS_PX / 2 + hit.r : 0;
  cross.notice = null;
  clearTimeout(cross.timer);
  cross.timer = setTimeout(sayAim, STEP_SAID_MS);
  cross.step.sayAt = performance.now() + STEP_SAID_MS;
  cross.keepUntil = performance.now() + 600;
  showAim();
}
// (as the card and the details change their size, the free map does: the card folds, a sheet rises, a note comes; not
// where the map has changed its size with them and MapLibre is still to follow, which places it then with the change)
const crossResized = new ResizeObserver(() => {
  const box = map.getContainer();
  if (keysOnMap() && box.clientWidth === viewSize.x && box.clientHeight === viewSize.y) placeCross();
});
crossResized.observe($('controls'));
crossResized.observe($('panel'));
// (and as the banner comes and goes, which the keys of the map stand above)
crossResized.observe($('banner'));
map.on('resize', () => { if (keysOnMap()) placeCross(); });

// ---------- the visitor's own position ----------

// Nothing asks for it before the visitor touches the button, and at the next
// visit the function is off again. The position stays in the browser: what
// the server and the map get to see is the section of the map, as always.

let watch = null; // the running navigator.geolocation.watchPosition; null while the function is off
// The map is on its way to the first position. Those that come meanwhile do
// not move it: following them at once would end the flight halfway in.
let arriving = false;
let flown = false; // the map has been at it since the function is on: not while only a list of connections starts there
let heldBack = false; // a position came while a finger was on the map that follows it, or as that turned: it goes there after it
let twoFingers = null; // the map as two fingers began to move it while it follows the visitor: { zoom, bearing }

// A crosshair, always, so that the button is known for what it is. What is in
// it says what the map does: nothing while it is elsewhere, a dot while it
// follows the visitor, an arrow on a blue button while it also turns with
// them. (Not the control MapLibre has for this: it moves the map before it
// says where the visitor is, and for a visitor outside the area the map is to
// stay where it is.)
const locateSign = icon(mdiCrosshairs);
locateSign.append(
  toDom({ tag: 'circle', attrs: { class: 'here', cx: 12, cy: 12, r: 4 }, children: [] }, true),
  toDom({ tag: 'path', attrs: { class: 'ahead', d: mdiNavigation, transform: 'translate(12 11.5) scale(0.5) translate(-12 -12)' }, children: [] }, true),
);
const locateButton = el('button', { type: 'button', class: 'locate', title: t('map.locate'), 'aria-label': t('map.locate'), 'aria-pressed': 'false', onclick: toggleLocating }, [locateSign]);
// (says in words that the map turns along, which no sign does; a screen reader has the name of the button and that it is pressed)
const facingHint = el('span', { class: 'facing-hint', dir: 'auto', 'aria-hidden': 'true', text: t('map.facingOn') });
facingHint.hidden = true;
/** For map.addControl: the button as a group of its own, like the zoom buttons. */
const locateControl = {
  onAdd: () => el('div', { class: 'maplibregl-ctrl maplibregl-ctrl-group own-icon locate-group' }, [locateButton, facingHint]),
  onRemove: () => locateButton.parentNode.remove(),
};

/** Brings the button in line with what is going on. */
function showLocating() {
  const on = watch !== null;
  const { position, follow } = state;
  // (the map turns with the visitor only while it follows them)
  if (!follow) endFacing();
  const here = follow && position !== null;
  // What a press does: shows where the visitor is; once the map is there, turns it with them, or no longer does. Where
  // it cannot, a press then ends what it began.
  const turns = here && canFace();
  const name = turns ? t('map.facing') : t('map.locate');
  locateButton.title = name;
  locateButton.setAttribute('aria-label', name);
  locateButton.setAttribute('aria-pressed', String(turns ? facing.on : follow));
  const classes = locateButton.classList;
  classes.toggle('follows', follow);
  classes.toggle('here', here);
  classes.toggle('turns', facing.on);
  // no position yet, or none any more: the icon turns, and is red once there was one
  classes.toggle('waiting', on && (!position || position.stale));
  classes.toggle('failing', on && Boolean(position?.stale));
  if (!facing.on) facingHint.hidden = true;
  showNorth();
}

/**
 * Whether a place is inside the outline of the area – by the even-odd rule, as
 * the veil is drawn. An instance without an outline has no area: there it is
 * the rectangle around all it covers. (Germany has one, its border.)
 */
function inArea(lat, lon) {
  if (!state.outline.length) return Boolean(state.bbox) && lat >= state.bbox[0] && lon >= state.bbox[1] && lat <= state.bbox[2] && lon <= state.bbox[3];
  let inside = false;
  for (const ring of state.outline) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [lat1, lon1] = ring[i];
      const [lat2, lon2] = ring[j];
      if ((lat1 > lat) !== (lat2 > lat) && lon < lon1 + ((lat - lat1) / (lat2 - lat1)) * (lon2 - lon1)) inside = !inside;
    }
  }
  return inside;
}

/**
 * How far below the visitor the open stop is on the screen, in pixels, with
 * the map turned to that bearing; null where none is open or the free map
 * has no room for both. (Nor while the map turns with them: the stop goes
 * round them then, and they would go up and down.)
 */
function stopBelow({ padding, fits }, bearing = map.getBearing()) {
  const { selection, position } = state;
  if (!fits || !position || facing.on || selection?.type !== 'station') return null;
  const stop = selection.data ?? state.stations.find(({ id }) => id === selection.id);
  if (!Number.isFinite(stop?.lat)) return null;
  const [there, here] = [stop, position].map(({ lat, lon }) => map.project([lon, lat]));
  const [x, y] = [there.x - here.x, there.y - here.y];
  const turned = (map.getBearing() - bearing) * Math.PI / 180;
  const across = x * Math.cos(turned) - y * Math.sin(turned);
  const below = x * Math.sin(turned) + y * Math.cos(turned);
  return Math.abs(across) <= viewSize.x / 2 - padding.left && Math.abs(below) <= viewSize.y - padding.bottom - padding.top ? below : null;
}
// The open stop (state.selection) that the visitor has walked out of reach of, or into it: from then on they are in the
// middle. At the limit the map would move to and fro as their position trembles.
let parted = null;

/**
 * How far from the middle of the map the visitor's position is kept while
 * the map follows it: on a phone in the middle of what the header card and
 * the details leave of it, not at the edge of one of them. A stop that is
 * open stays there with them, where there is room for both: one tapped is
 * not to slide away again.
 */
function ownOffset(bearing) {
  if (!narrowScreen.matches || state.board !== null) return [0, 0];
  const free = freeMap();
  if (!free.fits) return [0, 0];
  const [top, bottom] = [free.padding.top, viewSize.y - free.padding.bottom];
  const below = parted === state.selection ? null : stopBelow(free, bearing);
  const middle = (top + bottom) / 2;
  return [0, (below === null ? middle : Math.min(Math.max(middle, top - below), bottom - below)) - viewSize.y / 2];
}
/** Where that is on the map. */
function ownPlace() {
  const [x, y] = ownOffset();
  return [viewSize.x / 2 + x, viewSize.y / 2 + y];
}
/** The room they have there, with the cone while what is ahead is up: what comes up over the map is not to cover it. */
function ownBox() {
  const [x, y] = ownPlace();
  return { left: x - OWN_ROOM_PX, right: x + OWN_ROOM_PX, top: y - (facing.on ? FACING_CONE_PX : OWN_ROOM_PX), bottom: y + OWN_ROOM_PX };
}
const centreOnPosition = () => map.easeTo({ center: [state.position.lon, state.position.lat], offset: ownOffset() });

/** The cards leave another part of the map free: where the map follows the visitor, they go to the middle of that, and not only with their next position. */
function centreAfresh() {
  if (!state.follow || !state.position) return;
  if (facing.on) {
    turnAlong();
    return;
  }
  const at = map.project([state.position.lon, state.position.lat]);
  const [x, y] = ownPlace();
  if (Math.hypot(at.x - x, at.y - y) < 1) return;
  if (sightHeld.size || map.isMoving()) heldBack = true;
  else centreOnPosition();
}
let cardsMoved = null; // the timer that waits for the cards to rest
function cardsMove() {
  clearTimeout(cardsMoved);
  cardsMoved = setTimeout(() => {
    if ([panel, $('controls')].some((card) => card.classList.contains('dragging'))) cardsMove();
    else centreAfresh();
  }, CARDS_REST_MS);
}

function stopLocating() {
  navigator.geolocation.clearWatch(watch);
  watch = null;
  state.position = null;
  state.follow = false;
  flown = false;
  parted = null;
  forgetFacing();
  showLocating();
  placeMoved();
  draw();
}

/** That there is no position, and why: in the question where from, where it was asked for there (#430), else in the note of the map. */
function noPosition(text) {
  const said = placeRefused(text);
  stopLocating();
  if (!said) showNote(text);
}

/**
 * The map to the visitor's first position: in to LOCATE_ZOOM – less far if
 * the whole of an uncertain position would not be in view then, and never
 * out. After that the zoom is the visitor's.
 */
function flyToPosition() {
  const { lat, lon, accuracy } = state.position;
  const fit = Math.log2((Math.min(viewSize.x, viewSize.y) * metresPerPixel(lat, 0)) / (2 * accuracy));
  flown = true;
  map.flyTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), Math.min(LOCATE_ZOOM, fit)), offset: ownOffset() }, { arriving: true });
  // (not where motion is reduced: there the map is at the position at once)
  arriving = map.isMoving();
}

function onPosition({ coords }) {
  if (watch === null) return; // was on its way when the function was switched off
  const { latitude: lat, longitude: lon, accuracy } = coords;
  const first = !state.position;
  // Whoever is outside the area would be led to an empty map, and find it
  // again at the next visit as the section last looked at.
  if (first && !inArea(lat, lon)) {
    noPosition(t('locate.outside'));
    return;
  }
  const near = () => stopBelow(freeMap()) !== null;
  const wasNear = near();
  state.position = { lat, lon, accuracy, stale: false };
  if (!first && near() !== wasNear) parted = state.selection;
  faceCourse(coords);
  if (state.follow && !flown) flyToPosition();
  else if (state.follow && !arriving) {
    // (under a finger on the map it would end what that does, as two that turn it, and as the map turns by itself that: after
    // it, see "moveend" below)
    // (turning with them, it moves with them as well)
    if (facing.on && !sightHeld.size) turnAlong();
    else if (sightHeld.size || map.isRotating()) heldBack = true;
    else centreOnPosition();
  }
  showLocating();
  placeMoved();
  draw();
}

function onPositionError(error) {
  if (watch === null) return;
  // Once there is a position, one that fails to come is waited out: the next
  // may come, after a tunnel for instance. Until then the marker is grey.
  if (state.position && error.code !== error.PERMISSION_DENIED) {
    state.position.stale = true;
    // (the question where from does not wait for it longer)
    placeRefused(t('locate.failed'));
    showLocating();
    draw();
    return;
  }
  noPosition(error.code === error.PERMISSION_DENIED ? t('locate.denied') : t('locate.failed'));
}

/** Has the browser say where the visitor is, from now on; asked anew where it does so already. */
function startLocating() {
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  // (a position up to ten seconds old will do: the first one is there sooner)
  watch = navigator.geolocation.watchPosition(onPosition, onPositionError, { enableHighAccuracy: true, maximumAge: 10_000, timeout: LOCATE_TIMEOUT_MS });
  if (!facing.asks) window.addEventListener(COMPASS_EVENT, onCompass);
}

// One press shows where the visitor is and has the map follow them, the next
// one has it turn with them, and one more has north up again, as in the map
// apps they know: from then on a press changes between these two. Once they
// have moved the map away, the next press brings it back first. Where the map
// cannot turn with them (canFace), the second press switches the function off.
function toggleLocating() {
  // (the map is to be on the visitor, not on a chosen vehicle: see "the chosen vehicle in sight")
  sight = null;
  if (watch !== null && state.follow) {
    if (!state.position || !canFace()) stopLocating();
    else if (facing.on) pressNorth();
    else if (facing.asks) askToFace();
    else startFacing();
    return;
  }
  state.follow = true;
  keepMap();
  if (watch === null) startLocating();
  else if (state.position && !flown) flyToPosition();
  else if (state.position) centreOnPosition();
  showLocating();
}

// Moving the map by hand ends the following; the marker stays. Zooming and
// turning do not end it, and neither does what moves the map without a hand:
// the window changing its size, or the following itself.
map.on('movestart', (event) => {
  if (!state.follow || !state.position || !event.originalEvent || map.isZooming() || map.isRotating()) return;
  // (two fingers drag the map a little before they zoom or turn it: what they did shows as they come off)
  if (event.originalEvent.touches?.length > 1) {
    twoFingers = { zoom: map.getZoom(), bearing: map.getBearing() };
    return;
  }
  state.follow = false;
  showLocating();
});
map.on('moveend', (event) => {
  const from = twoFingers;
  twoFingers = null;
  if (from && state.follow && !zoomedOrTurned(from)) {
    state.follow = false;
    showLocating();
  }
  if (heldBack && !sightHeld.size) {
    heldBack = false;
    if (state.follow && state.position) centreOnPosition();
  }
  if (!event.arriving) return;
  arriving = false;
  // (the position may have become a better one during the flight)
  if (state.follow && state.position) centreOnPosition();
});

// ---------- which way the visitor faces ----------

// Once the visitor's position is shown, a cone at it says which way they
// face, and the map can turn with them, so that what is ahead of them is up
// (#418). It does so while it follows them: moved away or turned by hand, it
// stops. On foot the compass of the phone says the way. On board it does not:
// the steel of a vehicle bends it, and few hold their phone the way the bus
// goes. There it is the way their position moves, also while the bus waits.
// Like the position, the way stays in the browser.
const facing = {
  on: false, // whether the map turns with the visitor
  way: null, // in degrees clockwise from north; null while it is not known, as on most computers
  read: 0, // when it was last read
  heard: false, // whether the compass has said something
  drawn: null, // the way the cone was last drawn
  driven: null, // while they are on board: when their position last moved as fast, and in how many in a row since they walked { at, walked }
  // An iPhone tells the way only after a question, which has to come with a press: whether it is still to be asked.
  // (Told by what it lacks: Chromium has requestPermission as well, and asks nobody.)
  asks: typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function' && !('ondeviceorientationabsolute' in window),
  awaited: false, // whether the map is to turn with them as soon as the way is known
  turn: null, // the turning under way: see turnAlong
};
// (against north, and not against the way the phone pointed at first)
const COMPASS_EVENT = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
/** From one way to another the shorter way round, in degrees: less than 0 to the left. */
const turnBetween = (from, to) => ((((to - from) % 360) + 540) % 360) - 180;

/** Whether the map can turn with the visitor: it can be turned, and the device tells the way they face or has yet to be asked. */
const canFace = () => turnable && (facing.way !== null || facing.asks);

/**
 * The way a phone points, however it is held: lying in the hand the way of
 * its upper edge, upright that of what is behind it, and from the one to the
 * other as it is raised. The angle is how far the page is turned on the screen,
 * for a phone held on its side. Null where the event does not say.
 */
function compassWay({ webkitCompassHeading, webkitCompassAccuracy, absolute, alpha, beta, gamma }, angle) {
  // (an iPhone says it outright, for its upper edge, and by an accuracy below 0 that it does not know)
  if (Number.isFinite(webkitCompassHeading)) return webkitCompassAccuracy < 0 ? null : (webkitCompassHeading + angle + 360) % 360;
  if (!absolute || ![alpha, beta, gamma].every(Number.isFinite)) return null;
  const [a, b, g, s] = [alpha, beta, gamma, angle].map((degrees) => (degrees * Math.PI) / 180);
  // to the east and to the north, of the edge at the right, the upper edge and what is behind the phone
  const right = [Math.cos(a) * Math.cos(g) - Math.sin(a) * Math.sin(b) * Math.sin(g), Math.sin(a) * Math.cos(g) + Math.cos(a) * Math.sin(b) * Math.sin(g)];
  const top = [-Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b)];
  const behind = [-Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g), Math.cos(a) * Math.sin(b) * Math.cos(g) - Math.sin(a) * Math.sin(g)];
  // (the upper edge only as far as the phone lies: upright it leans to a side in many a hand, and beyond that points back)
  const flat = Math.max(0, Math.cos(b) * Math.cos(g));
  const [east, north] = [0, 1].map((axis) => flat * (top[axis] * Math.cos(s) + right[axis] * Math.sin(s)) + behind[axis]);
  return ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360;
}

function onCompass(event) {
  const way = compassWay(event, screen.orientation?.angle ?? 0);
  if (way === null) return;
  facing.heard = true;
  // (on board also while no position comes, as in a tunnel)
  if (facing.driven && (state.position?.stale || performance.now() - facing.driven.at < DRIVEN_HOLD_MS)) return;
  facing.driven = null;
  faceWay(way, COMPASS_SETTLE_S);
}

/** The way the visitor's position moves, where that is faster than on foot (speed and heading are null where the device does not say). */
function faceCourse({ speed, heading }) {
  const at = performance.now();
  if (speed > DRIVEN_MPS) {
    if (Number.isFinite(heading)) {
      facing.driven = { at, walked: 0 };
      faceWay(heading);
    } else if (facing.driven) facing.driven = { at, walked: 0 };
    return;
  }
  const { driven } = facing;
  if (!driven) return;
  driven.walked = speed > WALKED_MPS[0] && speed < WALKED_MPS[1] ? driven.walked + 1 : 0;
  if (driven.walked < WALKED_READINGS && at - driven.at < DRIVEN_HOLD_MS) return;
  facing.driven = null;
  if (facing.heard) return;
  // (a device without a compass, or one that may not tell it: after the ride nothing says the way)
  facing.way = null;
  endFacing();
  showLocating();
}

/** The way the visitor faces has come, evened out over so many seconds. */
function faceWay(way, settle = 0) {
  const at = performance.now();
  const first = facing.way === null;
  const part = first || !settle ? 1 : 1 - Math.exp(-(at - facing.read) / 1000 / settle);
  facing.read = at;
  facing.way = first ? way : (facing.way + part * turnBetween(facing.way, way) + 360) % 360;
  if (facing.awaited && state.follow && state.position) startFacing();
  else if (first) showLocating();
  turnAlong();
  // (a frame for the cone only where it would show: the readings come as fast as frames)
  if ((facing.drawn === null || Math.abs(turnBetween(facing.drawn, facing.way)) >= 1) && coneShows()) askDraw();
}

/** Whether the cone is on the map that is seen. */
function coneShows() {
  if (!state.position || state.position.stale || state.board === 100) return false;
  const { x, y } = map.project([state.position.lon, state.position.lat]);
  return x > -FACING_CONE_PX && y > -FACING_CONE_PX && x < viewSize.x + FACING_CONE_PX && y < viewSize.y + FACING_CONE_PX;
}

/** Asks an iPhone for the way, as it wants to be: with the press on the button. The map turns once the first one has come. */
async function askToFace() {
  const answer = await DeviceOrientationEvent.requestPermission().catch(() => 'denied');
  // (asked once: it gives the same answer until the page is loaded again)
  facing.asks = false;
  if (watch === null) return;
  if (answer === 'granted') window.addEventListener(COMPASS_EVENT, onCompass);
  // (on board the way is known without it, whatever the answer)
  if (facing.way !== null && state.follow) startFacing();
  else if (answer === 'granted') facing.awaited = state.follow;
  else if (facing.way === null) showNote(t('locate.noCompass'));
  showLocating();
}

function startFacing() {
  facing.awaited = false;
  facing.on = true;
  showLocating();
  hintFacing();
  turnAlong();
}

function endFacing() {
  facing.awaited = false;
  facing.on = false;
  if (facing.turn) endTurn();
}

/** With the visitor's position, the way they face is no longer asked for. */
function forgetFacing() {
  endFacing();
  window.removeEventListener(COMPASS_EVENT, onCompass);
  Object.assign(facing, { way: null, drawn: null, driven: null, heard: false });
}

// A hand that turns the map has it as it wants it.
map.on('rotatestart', (event) => {
  if (!event.originalEvent || !facing.on) return;
  endFacing();
  showLocating();
});

let facingHinted = null; // the timer that takes the line away
/** Says beside the button that the map turns along now, for a moment. */
function hintFacing() {
  facingHint.hidden = false;
  // (the button to north has come, and the line goes where the buttons leave it room)
  clearMapButtons();
  clearTimeout(facingHinted);
  facingHinted = setTimeout(() => { facingHint.hidden = true; }, FACING_HINT_MS);
}

/**
 * Puts that line beside the button; above or below the visitor where it would
 * cover them, as on a small phone, below the header card where it would go
 * under that, as under one unfolded on a phone held sideways, and to the left
 * of all the buttons that are at its height, short of details on that side
 * (right to left). Again whenever the buttons move (clearMapButtons).
 */
function placeHint() {
  const box = map.getContainer().getBoundingClientRect();
  const from = rightToLeft() && !narrowScreen.matches && !panel.hidden && state.board === null ? panel.getBoundingClientRect().right + 10 : Math.max(box.left, notch('left')) + 16;
  const button = locateButton.getBoundingClientRect();
  const buttons = [...map.getContainer().querySelectorAll('.maplibregl-ctrl-bottom-right > .maplibregl-ctrl-group:not([hidden])')].filter((group) => group.style.visibility !== 'hidden').map((group) => group.getBoundingClientRect());
  const put = (middle) => {
    facingHint.style.top = `${middle - button.top}px`;
    const half = facingHint.offsetHeight / 2;
    const left = Math.min(button.left, ...buttons.filter((r) => r.top < middle + half && r.bottom > middle - half).map((r) => r.left));
    facingHint.style.right = `${button.right - left + 10}px`;
    facingHint.style.maxWidth = `${left - 10 - from}px`;
    const r = facingHint.getBoundingClientRect();
    return { left: r.left - box.left, right: r.right - box.left, top: r.top - box.top, bottom: r.bottom - box.top };
  };
  // (touching is no covering, and a place just above or below comes out a hair off)
  const meets = (r, other) => r.left < other.right - 1 && r.right > other.left + 1 && r.top < other.bottom - 1 && r.bottom > other.top + 1;
  const own = ownBox();
  const covers = (r) => meets(r, own);
  const card = controls.getBoundingClientRect();
  const underCard = (r) => meets(r, { left: card.left - box.left, right: card.right - box.left, top: card.top - box.top, bottom: card.bottom - box.top });
  const credits = map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.getBoundingClientRect().top ?? box.bottom;
  let beside = (button.top + button.bottom) / 2;
  let line = put(beside);
  // (one of several lines beside a button at the foot of the map: not over the credits)
  if (line.bottom + box.top > credits) {
    beside = credits - facingHint.offsetHeight / 2;
    line = put(beside);
  }
  // (between the card's foot and the credits; twice, as it may take more lines where the buttons leave it less room)
  for (let pass = 0; pass < 2 && underCard(line); pass++) {
    const high = facingHint.offsetHeight;
    beside = card.bottom + high / 2 + Math.max(0, Math.min(6, (credits - card.bottom - high) / 2));
    line = put(beside);
  }
  if (covers(line)) {
    const { padding } = freeMap();
    const half = (line.bottom - line.top) / 2;
    const others = [own.top - half, own.bottom + half].map((middle) => middle + box.top).sort((p, q) => Math.abs(p - beside) - Math.abs(q - beside));
    const fits = others.some((middle) => {
      const r = put(middle);
      return r.top >= padding.top && r.bottom <= viewSize.y - padding.bottom && !covers(r) && !underCard(r);
    });
    if (!fits) put(beside);
  }
}

/** How far the visitor is from a place of the map, in pixels. */
function awayFrom(place) {
  const [a, b] = [map.project([state.position.lon, state.position.lat]), map.project(place)];
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Turns the map after the way the visitor faces and moves it after them,
 * until both rest. With every frame a little, as a weight on a spring
 * follows (critically damped: as fast as it can without swinging past), so
 * that it is even however seldom and unevenly the readings come. For
 * MapLibre it is one long move (easeId), as much of the page runs at the end
 * of one. It leaves the map to a finger, and to whatever else moves it; the
 * next reading goes on from where that ends.
 */
function turnAlong() {
  if (!facing.on || facing.turn || facing.way === null || sightHeld.size || map.isMoving() || state.board === 100) return;
  const offset = ownOffset();
  const centre = map.unproject(ownPlace());
  if (Math.abs(turnBetween(map.getBearing(), facing.way)) < FACING_WAKE_DEG && awayFrom(centre) < 1) return;
  const at = performance.now();
  facing.turn = { bearing: map.getBearing(), speed: 0, centre: [centre.lng, centre.lat], offset, at, begun: at, moved: at, pausing: false };
  turnOn();
}

/** The next bit of it, for the next frame: after each frame of the map. */
function turnOn() {
  const { turn } = facing;
  if (!turn) return;
  // (left to a finger as it is: map.stop() would end what that begins, and the move ends by itself)
  if (sightHeld.size) {
    facing.turn = null;
    return;
  }
  // (nobody sees the map behind a board)
  if (state.board === 100) {
    endTurn();
    return;
  }
  const at = performance.now();
  const passed = Math.min(0.1, (at - turn.at) / 1000);
  turn.at = at;
  const off = turnBetween(facing.way, turn.bearing);
  // (where they are kept changes as details open, close or are drawn up)
  const offset = ownOffset();
  if (Math.abs(off) > FACING_WAKE_DEG || awayFrom(turn.centre) > 1 || Math.abs(offset[1] - turn.offset[1]) > 1) turn.moved = at;
  if (at - turn.moved > FACING_STILL_MS) {
    endTurn();
    return;
  }
  const pull = 2 / (facing.driven ? DRIVEN_LAG_S : FACING_LAG_S);
  const push = (turn.speed + pull * off) * passed;
  const rest = Math.exp(-pull * passed);
  turn.speed = (turn.speed - pull * push) * rest;
  turn.bearing = facing.way + (off + push) * rest;
  const part = 1 - Math.exp(-passed / 0.25);
  const nearer = (from, to) => to.map((goal, axis) => from[axis] + (goal - from[axis]) * part);
  turn.centre = nearer(turn.centre, [state.position.lon, state.position.lat]);
  turn.offset = nearer(turn.offset, offset);
  if (at - turn.begun > FACING_BREAK_MS) {
    turn.begun = at;
    turn.pausing = true;
    map.stop();
    turn.pausing = false;
    // (what waited for that has the map now)
    if (map.isMoving()) facing.turn = null;
    if (!facing.turn) return;
  }
  // (all of it with the next frame; how long it takes only says how long MapLibre waits for a further one)
  map.easeTo({ bearing: turn.bearing, center: turn.centre, offset: turn.offset, duration: 400, easing: () => 1, easeId: 'facing', essential: true });
}
map.on('render', turnOn);

function endTurn() {
  facing.turn = null;
  map.stop();
}
map.on('moveend', () => {
  if (facing.turn && !facing.turn.pausing) facing.turn = null;
});

// ---------- the chosen vehicle in sight ----------

// The vehicle of an open trip stays in sight as it moves on (#411). A tap
// on it glides the map at once, so that it lies in the middle of the free map
// (what the card and the details leave of it, freeMap) with room for its way
// over the next SIGHT_LEAD_S; from then on the map takes a step after it
// every few seconds, a faster one more often, so that no step is long. Where
// it comes within the band at the edge of the free map all the same, as one
// whose trip was opened before it came into sight, one glide brings it back.
// Dragging the map by hand (a finger, the mouse, a key) ends this, as it ends
// following the visitor's own position; a zoom does not, unless it leaves the
// vehicle heading out of the free map. A tap on the vehicle opens its trip
// again, and with it this.
const SIGHT_BAND_PX = 44; // at least; 15 % of the free map's shorter side where that is more, a quarter of a side at most
const SIGHT_REST_PX = 60; // the least room a side leaves inside the band; one that leaves less has none (see sightPlace)
const SIGHT_MARK_PX = 22; // how far a vehicle's mark reaches from its middle, with the ring of the chosen one
const SIGHT_LEAD_S = 60;
const SIGHT_STEP_S = 5; // its way over that, as where it is every so many seconds
const SIGHT_GLIDE_MS = [300, 800]; // a glide's length, by how far it goes (1.5 ms a pixel) within these
const SIGHT_REST_MS = 1000; // after a glide, before the next one
const SIGHT_STEP_PX = 24; // a step: once it is this far from where the last glide put it,
const SIGHT_BEAT_MS = [2000, 5000]; // and that glide began this long ago: 5 s, less where a step would go further than
const SIGHT_STRIDE = 1 / 3; // this much of the free map's shorter side, but 2 s at the least
const SIGHT_STEP_MS = [300, 1000]; // a step's length, by how far it goes (6 ms a pixel) within these
const SIGHT_GRIP_MS = 320; // the ring closing in on the vehicle as it is tapped
const SIGHT_GRIP_PX = 12;
const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// The trip whose vehicle is kept in sight (its selection), and whether that
// vehicle has been on the free map since: one tapped there has, one whose
// trip opened while it was still far off, at the stop it sets out from, has
// not, and the map does not fly there when it sets off. Whether it is to
// glide at once (as it is tapped), until when the last glide rests, where it
// put the vehicle and when it ended, and when the vehicle was tapped.
let sight = null; // { selection, seen, now, rests, spot, stepped, gripped }

/** Keeps the vehicle of what is opened in sight, where it is a trip; one in sight already, as one tapped on the map, is seen. */
function keepInSight(selection, seen = false) {
  sight = selection?.type === 'trip' ? { selection, seen, now: seen, rests: 0, spot: null, stepped: 0, gripped: seen ? performance.now() : 0 } : null;
  if (seen) sightSeen();
}

/** How much further out the ring of the chosen vehicle is drawn, as it closes in on it after the tap. */
function sightGrip() {
  const left = sight?.gripped ? 1 - (performance.now() - sight.gripped) / SIGHT_GRIP_MS : 0;
  if (left <= 0 || calmMotion()) return 0;
  askDraw();
  return SIGHT_GRIP_PX * left * left;
}

/**
 * The vehicle kept in sight has been on the free map: following the visitor
 * would take the map away from it, so that ends (the last one asked for wins,
 * as the other way round). Not before: a trip opened while its vehicle is
 * far off leaves the map with the visitor until the vehicle comes.
 */
function sightSeen() {
  sight.seen = true;
  if (!state.follow) return;
  state.follow = false;
  showLocating();
}

/**
 * The vehicle kept in sight, where it is on the screen, the free map, and
 * across and up and down the band at its edge and how far inside it the
 * vehicle is put: null where there is none to keep in sight now. `hidden`:
 * also where its kind is switched off.
 */
function sightPlace(hidden = false) {
  if (!sight || sight.selection !== state.selection || state.board !== null) return null;
  const v = state.vehicles.get(sight.selection.id);
  if (!v || v.lat === null || !(hidden || state.enabled.has(v.mode))) return null;
  // (a sheet raised to the top leaves no map to keep it in: it is brought back once the sheet comes down)
  const { padding, fits } = freeMap();
  if (!fits) return null;
  const room = { left: padding.left, top: padding.top, right: viewSize.x - padding.right, bottom: viewSize.y - padding.bottom };
  const [width, height] = [room.right - room.left, room.bottom - room.top];
  const wide = Math.max(SIGHT_BAND_PX, 0.15 * Math.min(width, height));
  // (a side too short for the band and room inside it, as the strip a phone on its side leaves below the card, has none:
  // it glides once the vehicle is off it, and puts it back with its mark and ring on the free map)
  const sides = [width, height].map((size) => {
    const band = Math.min(wide, 0.25 * size);
    return size - 2 * band >= SIGHT_REST_PX ? [band, band] : [0, Math.min(SIGHT_MARK_PX, 0.25 * size)];
  });
  return { v, at: map.project([v.lon, v.lat]), room, band: sides.map(([band]) => band), inset: sides.map(([, inset]) => inset) };
}

/** Whether the vehicle kept in sight is on the free map, so far inside the edge across and up and down. */
function chosenIn({ at, room }, [x, y]) {
  return at.x >= room.left + x && at.x <= room.right - x && at.y >= room.top + y && at.y <= room.bottom - y;
}

/** Where the vehicle kept in sight will be in so many seconds, from where it is drawn now, in pixels. */
function sightAhead({ v, at }, seconds, time = now()) {
  const there = positionAt(v.knots, time + seconds);
  const point = map.project([there.lon, there.lat]);
  return [point.x - at.x, point.y - at.y];
}

/**
 * Whether the map is to glide for the vehicle kept in sight: where it is off
 * the free map, or heads into the band at its edge. Not where it is in the
 * band and heads away from it, as at the edge it was put back at, where it
 * comes from, or where a delay that has grown sets it back a little.
 */
function sightDue(place) {
  const { at, room, band } = place;
  if (chosenIn(place, band)) return false;
  if (!chosenIn(place, [0, 0])) return true;
  const [dx, dy] = sightAhead(place, SIGHT_STEP_S);
  return (dx < 0 && at.x < room.left + band[0]) || (dx > 0 && at.x > room.right - band[0])
    || (dy < 0 && at.y < room.top + band[1]) || (dy > 0 && at.y > room.bottom - band[1]);
}

/** With each frame: the glide or step after the chosen vehicle that is due, if one is. */
function glideToChosen() {
  // (one glide at a time, with a rest after it: never one with every frame, where the map could not go as far as asked)
  if (!sight || map.isMoving() || performance.now() < sight.rests) return;
  // (not while the sheet or the card is pulled: where it comes to rest says how much map is free; nor under a finger
  // or a mouse button on the map: a move of the map resets the gesture they begin)
  if (panel.classList.contains('dragging') || $('controls').classList.contains('dragging') || sightHeld.size) return;
  const place = sightPlace();
  if (!place) return;
  if (!sight.seen) {
    if (!chosenIn(place, [0, 0])) return;
    sightSeen();
    // (where it comes into sight is where it is followed from)
    sight.spot ??= [place.at.x, place.at.y];
    sight.stepped = performance.now();
  }
  // A step each time it has gone on far enough since the last glide: every
  // 5 s, or as often as keeps a step to a third of the free map's shorter
  // side (a fast train close up); where motion is reduced, none, only the
  // glides (then jumps) at the tap and at the band.
  const speed = Math.hypot(...sightAhead(place, SIGHT_STEP_S)) / SIGHT_STEP_S;
  const stride = SIGHT_STRIDE * Math.min(place.room.right - place.room.left, place.room.bottom - place.room.top);
  const beat = Math.max(SIGHT_BEAT_MS[0], Math.min(SIGHT_BEAT_MS[1], 1000 * stride / speed));
  const step = sight.spot && !sight.now && !calmMotion() && performance.now() >= sight.stepped + beat
    && Math.hypot(place.at.x - sight.spot[0], place.at.y - sight.spot[1]) >= SIGHT_STEP_PX;
  const quick = sight.now || sightDue(place);
  if (!quick && !step) return;
  sight.now = false;
  // Its way over the next while lies in the middle, across and up and down
  // each on its own: where all of it does not fit within the band, as much
  // of it from now on as does. So it is put behind the middle on a straight
  // way, where its way turns back it is not put where it goes first, and
  // where even its next seconds do not fit, as for a fast train close up, it
  // is put at the edge it comes from.
  const { at, room, inset } = place;
  const time = now();
  const way = [[0, 0]];
  for (let s = SIGHT_STEP_S; s <= SIGHT_LEAD_S; s += SIGHT_STEP_S) way.push(sightAhead(place, s, time));
  const middle = (axis, from, to) => {
    // (a pixel inside: where it is put is within the band, whatever the rounding)
    const most = Math.max(0, to - from - 2 * inset[axis] - 2);
    let [low, high] = [0, 0];
    for (const step of way) {
      const d = step[axis];
      if (Math.max(high, d) - Math.min(low, d) > most) {
        if (d > high) high = low + most;
        else low = high - most;
        break;
      }
      [low, high] = [Math.min(low, d), Math.max(high, d)];
    }
    return (from + to) / 2 - (low + high) / 2;
  };
  const x = middle(0, room.left, room.right);
  const y = middle(1, room.top, room.bottom);
  // The map moves by as much as the vehicle is to go: gliding, or in one
  // jump where motion is reduced (MapLibre then keeps the centre of an
  // easeTo, and nothing else of it, so the centre is said and not an offset).
  // A glide at the tap or at the band is quick, to be seen as its answer; a
  // step, which comes of itself, takes longer the further it goes, easing in
  // and out. It puts the vehicle where it is to be as it ends, not where it
  // was as it began: a fast one is not left a long way on, to be pulled
  // back. The next step is counted from where this one begins, the rest
  // from where it ends, or would.
  // (one further than across the screen, as after the sheet was at the top for minutes, jumps: a sweep that fast shows nothing)
  const far = Math.hypot(at.x - x, at.y - y);
  const [least, most, perPx] = quick ? [...SIGHT_GLIDE_MS, 1.5] : [...SIGHT_STEP_MS, 6];
  const duration = far > Math.hypot(viewSize.x, viewSize.y) ? 0 : Math.round(Math.min(most, Math.max(least, perPx * far)));
  const [ax, ay] = duration ? sightAhead(place, duration / 1000, time) : [0, 0];
  const kept = sight;
  kept.spot = [x, y];
  kept.stepped = performance.now();
  kept.rests = performance.now() + duration + SIGHT_REST_MS;
  map.once('moveend', () => {
    kept.rests = Math.min(kept.rests, performance.now() + SIGHT_REST_MS);
  });
  const centre = map.project(map.getCenter());
  const easing = quick ? undefined : (t) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t));
  map.easeTo({ center: map.unproject([centre.x + at.x + ax - x, centre.y + at.y + ay - y]), duration, ...(easing && { easing }) });
}

// The pointers (fingers, a mouse button) down on the map now, see glideToChosen,
// and the map as the first came down (a drag has moved it a little by the
// time it says it has begun): its zoom, its turn, its middle, and how far a hand may
// slip without meaning to move it, a finger further than a mouse.
const SIGHT_SLIP_PX = { mouse: 8, other: 12 };
const sightHeld = new Set();
let held = null;
map.getCanvasContainer().addEventListener('pointerdown', (event) => {
  if (!sightHeld.size) held = { zoom: map.getZoom(), bearing: map.getBearing(), centre: map.getCenter(), slip: SIGHT_SLIP_PX[event.pointerType === 'mouse' ? 'mouse' : 'other'] };
  sightHeld.add(event.pointerId);
}, true);
for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, (event) => sightHeld.delete(event.pointerId), true);

// A move by hand (a finger, the mouse, a key) ends it, as it comes to rest,
// where it dragged the map: what the visitor moved into sight is not taken
// back, as the map no longer follows their own position once they move it.
// A slip of a few pixels is not a drag.
// A zoom goes on, unless it leaves the vehicle where the map would have to
// glide for it at once (sightDue): a pinch on the vehicle, + and −, which
// zoom around it, the wheel, a double tap. So does turning the map (#418). All this also while the vehicle's
// kind is switched off, so that switching it on again does not bring the map
// back. Not the glides, nor what moves the map for the details; nor before
// the vehicle has been on the free map, as the map is moved to look for it.
let grabbed = null; // the map as a move by hand began, as held is
/** Whether the map was zoomed or turned since it was as `from` says, and not only moved. */
const zoomedOrTurned = (from) => Math.abs(map.getZoom() - from.zoom) >= 0.01 || Math.abs(map.getBearing() - from.bearing) >= 0.5;
map.on('movestart', (event) => {
  if (!event.originalEvent) return;
  grabbed = sight?.seen ? (sightHeld.size ? held : { zoom: map.getZoom(), bearing: map.getBearing(), centre: map.getCenter(), slip: 0 }) : null;
});
map.on('moveend', (event) => {
  if (!event.originalEvent) return;
  const from = grabbed;
  grabbed = null;
  if (!sight?.seen || sight.selection !== state.selection || !freeMap().fits) return;
  const place = sightPlace(true);
  const zoomed = from !== null && zoomedOrTurned(from);
  const [was, is] = from ? [map.project(from.centre), map.project(map.getCenter())] : [];
  const slipped = from !== null && !zoomed && Math.hypot(was.x - is.x, was.y - is.y) <= from.slip;
  if (slipped) return;
  // (a zoom around it with the map's buttons leaves it where it was: it stays in sight, also in the band)
  if (!place || (!event.aroundChosen && (!zoomed || sightDue(place)))) {
    sight = null;
    return;
  }
  // (followed on from where the zoom left it, the next step after a beat)
  sight.spot = [place.at.x, place.at.y];
  sight.stepped = performance.now();
});

// While the vehicle is kept in sight on the free map, the map's + and −
// zoom around it, not around the middle of the screen, which on a phone is
// the top of the details: it stays where it is, and goes on being followed,
// as with a pinch on it. So does the visitor's position while the map
// follows that.
map.getContainer().addEventListener('click', (event) => {
  const button = event.target.closest?.('.maplibregl-ctrl-zoom-in, .maplibregl-ctrl-zoom-out');
  const place = button && sight?.seen && sightPlace();
  const on = place && chosenIn(place, [0, 0]) ? place.v : button && state.follow ? state.position : null;
  if (!on) return;
  event.preventDefault();
  event.stopPropagation();
  const around = [on.lon, on.lat];
  if (button.classList.contains('maplibregl-ctrl-zoom-in')) map.zoomIn({ around }, { originalEvent: event, aroundChosen: true });
  else map.zoomOut({ around }, { originalEvent: event, aroundChosen: true });
}, true);

// ---------- which way is up ----------

// The map can be turned (#418): by two fingers, by the right mouse button, or
// with the keyboard (turnKey). A pinch that is a little askew does not turn
// it: MapLibre waits for a twist of 25 px. Let go within a few degrees of
// north, it goes there. While it is turned, a button on top of the map's
// others has a compass needle, the filled half of which points to the north,
// and turns the map back. With north up it is not there, and the others stay
// where they are as it comes and goes. Which way the map is turned is not
// kept: not for the next visit and not in an address, so that nobody opens a
// turned map without knowing why.
let turnable = false;
let drawnMap = false; // whether the map is drawn from a style, and not made of picture tiles
let styleThere = false; // whether a style has come
/**
 * Whether the map may be turned: not one of picture tiles, whose names are
 * part of the pictures and would turn with them, nor a screen on a wall. And
 * not before its style has come, as at a start without a connection: until
 * then nothing glides, and the button could not turn it back.
 */
function mayTurn(drawn = drawnMap) {
  drawnMap = drawn;
  turnable = drawnMap && styleThere && !FIXED;
  if (turnable) {
    map.dragRotate.enable();
    map.touchZoomRotate.enableRotation();
  } else {
    map.dragRotate.disable();
    map.touchZoomRotate.disableRotation();
    endFacing();
    if (map.getBearing()) map.setBearing(0);
  }
  // (the button for the visitor's position is named for what it does then)
  showLocating();
  // (what the keys do, for a screen reader: see "aria-describedby" of the map)
  $('map-keys').textContent = [t('map.keys'), turnable && t('map.keysShift')].filter(Boolean).join(' ');
}

map.on('style.load', () => {
  styleThere = true;
  mayTurn();
});

const needle = toDom({ tag: 'svg', attrs: { class: 'icon needle', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, children: [
  { tag: 'path', attrs: { class: 'north', d: 'M12 1 16.5 12h-9z' }, children: [] },
  { tag: 'path', attrs: { class: 'south', d: 'M12 21.4 8.5 12.8h7z' }, children: [] },
] });
const northButton = el('button', { type: 'button', title: t('map.north'), 'aria-label': t('map.north'), onclick: pressNorth }, [needle]);
const northGroup = el('div', { class: 'maplibregl-ctrl maplibregl-ctrl-group own-icon' }, [northButton]);
northGroup.hidden = true;
/** For map.addControl: the button as a group of its own, like the zoom buttons. */
const northControl = { onAdd: () => northGroup, onRemove: () => northGroup.remove() };

// (A right-drag that ends over a card would open the browser's menu there, where that comes as the button is let go, as on
// Windows.)
let rightDrag = false;
window.addEventListener('pointerdown', (event) => { rightDrag = turnable && event.button === 2 && map.getCanvasContainer().contains(event.target); }, true);
window.addEventListener('contextmenu', (event) => {
  if (rightDrag) event.preventDefault();
  rightDrag = false;
}, true);

let northPressed = null; // after a press on the button: the timer that lets it go
/** The needle as the map is turned, and the button only while it is, or turns with the visitor: north may be ahead of them for a moment. */
function showNorth() {
  const bearing = map.getBearing();
  // (less than a degree cannot be seen, and a glide to north ends a hair beside it)
  const hidden = Math.abs(bearing) < 0.5 && northPressed === null && !facing.on;
  needle.style.transform = `rotate(${-bearing}deg)`;
  if (hidden === northGroup.hidden) return;
  // (the keyboard on it goes on to the map, as from the card that points to what is open: hidePointer)
  const keys = hidden && document.activeElement === northButton && northButton.matches(':focus-visible');
  northGroup.hidden = hidden;
  if (keys) map.getCanvas().focus();
}
map.on('rotate', showNorth);

/**
 * A press on the button. It stays a moment longer than the map takes to turn,
 * so that a second press, as of a double tap, meets it again and not the map
 * under it, where it would close what is open. North is to stay up: the map
 * no longer turns with the visitor.
 */
function pressNorth() {
  const stay = () => {
    clearTimeout(northPressed);
    northPressed = setTimeout(() => {
      northPressed = null;
      showNorth();
    }, NORTH_STAYS_MS);
  };
  if (facing.on) {
    stay();
    endFacing();
    showLocating();
  }
  const turn = () => {
    stay();
    if (map.getBearing()) turnNorth();
  };
  // (on its way to a stop or the visitor's position, the map gets there first; not where a hand takes it from there)
  if (map.isZooming()) map.once('moveend', () => { if (!sightHeld.size) turn(); });
  else turn();
}

/**
 * Turns the map back to north around what is looked at, so that this stays
 * where it is: the visitor's own position where the map follows it, else the
 * vehicle of the open trip or the open stop, where it is on the free map,
 * else the middle of the free map, also on a phone with details open.
 */
function turnNorth() {
  const { padding } = freeMap();
  const room = { left: padding.left, top: padding.top, right: viewSize.x - padding.right, bottom: viewSize.y - padding.bottom };
  const { selection } = state;
  const open = state.board !== null ? null : selection?.type === 'trip' ? state.vehicles.get(selection.id) : selection?.type === 'station' ? selection.data : null;
  const inRoom = (place) => Number.isFinite(place?.lat) && Number.isFinite(place.lon) && chosenIn({ at: map.project([place.lon, place.lat]), room }, [0, 0]);
  // (followed, it goes back into the middle as well: the hand that turned the map may have moved it a little)
  const about = state.follow && state.position ? { center: [state.position.lon, state.position.lat], offset: ownOffset(0) }
    : { around: inRoom(open) ? [open.lon, open.lat] : map.unproject([(room.left + room.right) / 2, (room.top + room.bottom) / 2]) };
  // (a half-turn takes longer than a few degrees)
  map.easeTo({ bearing: 0, ...about, duration: 250 + 250 * (Math.abs(map.getBearing()) / 180) });
}

// Let go close to north, by hand or as it ran on from that, the map goes
// there. (MapLibre does it too, bearingSnap, but around the middle of the
// whole map, which details may cover. After what follows the visitor or the
// vehicle has read the gesture, whose "moveend" come before this one.)
map.on('moveend', (event) => {
  const bearing = Math.abs(map.getBearing());
  if (event.originalEvent && bearing > 0.01 && bearing < NORTH_SNAP_DEG) turnNorth();
});

// ---------- the pointer to what is open ----------

// Where the vehicle of an open trip, or an open stop, is wholly out of sight
// (off the screen, under the header card or the details), as after the map
// was dragged away from it, or for a trip opened while its vehicle is far
// off, a card at the edge of the map says what it is, in the words of its
// details: the line in its badge, "Bus 84", or the stop's mark and its name
// (#411). An arrow at its end turns towards it. A tap, a click or the
// keyboard on the card glides the map back to it, into the middle of the
// free map (freeMap), and the vehicle is followed again (keepInSight). The
// card sits where the way from the middle of the free map to what it
// points to reaches the edge of the screen, and where a card covers that,
// round that card: it follows the edge of the screen up to the header card
// or the details and goes round them only where they are, as below the
// header card or below short details on a wide screen. It gives way to
// the map's buttons and notes, sliding along them. Not while the map
// follows the vehicle, which brings it back by itself.
const POINTER_CLEAR_PX = 8; // kept free around the map's buttons and notes (around the cards and at the screen's edges: the margin of freeMap)
const POINTER_CLOSE_PX = 4; // kept free around all of them where there is no other place for it
const POINTER_WIDE = { across: 0.85, side: 0.75 }; // the most of the seen map's width there it takes at a top or foot, and at a side (where most
// names of stops still fit on a phone, which begin with their town: "Nürnberg Celtisplatz")
const POINTER_REACH_PX = 12; // how far the mark of a stop reaches from its middle (a vehicle's: SIGHT_MARK_PX)
const POINTER_BACK_PX = 16; // how far into sight it is to come before the card goes: not one that blinks at the edge
const POINTER_ARROW_PX = 21; // from the card's end to the middle of its arrow: border, padding and half the arrow (style.css)
const POINTER_TALL_PX = 44; // its height (style.css): less map than that below short details, and they count as reaching the foot
const POINTER_GLIDE_MS = 250; // a jump of more than its height glides this long
const pointer = el('button', { type: 'button', class: 'pointer' }, [el('span', { class: 'what', dir: 'auto' }), icon(mdiArrowRight)]);
pointer.hidden = true;
pointer.addEventListener('click', pointBack);
// (after the map in the order of the keyboard, before its buttons)
map.getCanvasContainer().after(pointer);
let pointed = null; // what the card shows: { key, wide, size }, and where it went and what it pointed to there: { goal, at }
let movedByHand = false; // whether a hand moves the map now: the card is not put up in the middle of a glide or a flight
map.on('movestart', (event) => {
  movedByHand = Boolean(event.originalEvent);
});
map.on('moveend', () => {
  movedByHand = false;
});

/**
 * What the card points to, where it is out of sight: where it is on the
 * screen, the free map, what tells it from another (key), what a screen
 * reader hears (said) and what the card shows (shown); else null.
 */
function pointerTarget() {
  const selection = state.selection;
  if (!selection || FIXED || state.display || state.board !== null || panel.hidden) return null;
  // (nor while what the search found or the settings hang over the map: what is looked at there comes first)
  if ($('search').classList.contains('open') || !$('settings').hidden) return null;
  let target = null;
  if (selection.type === 'trip') {
    // (followed, the map brings it back by itself, unless a hand holds the map)
    if (sight?.selection === selection && sight.seen && !sightHeld.size) return null;
    // (not while its details are coming, with which the map may go to it, fitTrip; but where they fail to come, as offline)
    if (!selection.loaded && !selection.failing) return null;
    const v = state.vehicles.get(selection.id);
    if (!v || v.lat === null || !state.enabled.has(v.mode)) return null;
    const said = lineSaid(v.line, v.mode);
    target = {
      lon: v.lon, lat: v.lat, reach: SIGHT_MARK_PX, key: `trip ${v.line} ${v.mode} ${language}`, said,
      shown: () => [toDom(badgeOf(`${said.charAt(0).toUpperCase()}${said.slice(1)}`, v.mode))],
    };
  } else if (selection.type === 'station' && selection.data?.lat !== undefined) {
    const { data } = selection;
    const loved = favouriteStop(data);
    target = {
      lon: data.lon, lat: data.lat, reach: POINTER_REACH_PX, key: `station ${data.id} ${loved} ${language}`, said: data.name,
      shown: () => {
        const { modes } = openStop(data);
        return [...(modes.length ? [toDom(stopSign(modes, modes[0], loved))] : []), el('span', { class: 'name', text: data.name })];
      },
    };
  }
  if (!target) return null;
  const { padding, fits, margin } = freeMap();
  if (!fits) return null;
  const room = { left: padding.left, top: padding.top, right: viewSize.x - padding.right, bottom: viewSize.y - padding.bottom };
  const at = map.project([target.lon, target.lat]);
  // How far into sight its middle is, less than nothing out of it: on the
  // screen, and clear of the header card and of the details over the map.
  // Not the free map, which only says where the card goes and where a press
  // puts it: what lies beside it is seen as well, as on a wide screen below
  // the header card. A card comes once its mark is wholly out of sight, and
  // goes once it is well in sight again.
  const seen = Math.min(at.x, viewSize.x - at.x, at.y, viewSize.y - at.y, outsideOf(coverOf($('controls')), at), outsideOf(coverOf(panel), at));
  if (pointer.hidden ? seen > -target.reach : seen > POINTER_BACK_PX) return null;
  return { ...target, at, room, margin };
}

/**
 * The box of a card over the map, as far as it hides it: a side of it at the
 * edge of the screen goes on past it, as the sheet of the details does across
 * a phone, so that what is under it at the side of the screen is as deep under
 * it as its top says.
 */
function coverOf(node) {
  const { left, top, right, bottom } = node.getBoundingClientRect();
  return { left: left <= 0 ? -Infinity : left, top: top <= 0 ? -Infinity : top, right: right >= viewSize.x ? Infinity : right, bottom: bottom >= viewSize.y ? Infinity : bottom };
}

/** How far a point is outside a box, less than nothing inside it: as far as it is from its nearest edge. */
function outsideOf(box, { x, y }) {
  const [dx, dy] = [Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom)];
  return dx || dy ? Math.hypot(dx, dy) : -Math.min(x - box.left, box.right - x, y - box.top, box.bottom - y);
}

/** With each frame: the card put where it points from, or taken away. */
function placePointer() {
  const target = pointerTarget();
  // (not while the sheet or the card is pulled: where it comes to rest says how much map is free)
  if (!target || panel.classList.contains('dragging') || $('controls').classList.contains('dragging')) {
    hidePointer();
    return;
  }
  // (not put up in the middle of a glide or a flight, which may be bringing it; turning with the visitor the map hardly ever rests)
  const fresh = pointer.hidden;
  if (fresh && map.isMoving() && !movedByHand && !facing.turn) return;
  const { at, room, margin } = target;
  // (what it keeps clear of, read before anything is written)
  const box = map.getContainer().getBoundingClientRect();
  const inMap = (r, more) => ({ left: r.left - box.left - more, top: r.top - box.top - more, right: r.right - box.left + more, bottom: r.bottom - box.top + more });
  const cardsOver = [$('controls'), panel].map((node) => node.getBoundingClientRect()).filter((r) => r.width && r.height).map((r) => inMap(r, margin));
  // The map that is seen: the screen but for the margin at its edges, and
  // but for the header card and the details with the margin around them,
  // each going on past the screen's edge where it reaches it: on a wide
  // screen the header card past its top and its start, the details past
  // their top and end, and past their foot only where they reach down to
  // it. Where that leaves too little map for the card between two cards,
  // less than four margins across as it is wide, the shallower of them
  // goes on across the screen: the header card above the map beside it on
  // a phone held sideways or a tablet. Where it leaves less than the
  // card's height below or above one, that card goes on to the screen's
  // edge there.
  const edge = { left: margin, top: margin, right: viewSize.x - margin, bottom: viewSize.y - margin };
  const cards = cardsOver.map((r) => ({ left: r.left <= edge.left ? -Infinity : r.left, top: r.top <= edge.top ? -Infinity : r.top, right: r.right >= edge.right ? Infinity : r.right, bottom: r.bottom >= edge.bottom ? Infinity : r.bottom }));
  const shallower = (a, b) => (a.top === -Infinity && b.top === -Infinity ? (a.bottom < b.bottom ? a : b) : a.bottom === Infinity && b.bottom === Infinity ? (a.top > b.top ? a : b) : null);
  for (const a of cards) {
    for (const b of cards) {
      if (!(a.left < b.left && b.left - a.right < 4 * margin && a.top < b.bottom && b.top < a.bottom)) continue;
      const band = shallower(a, b);
      if (band) Object.assign(band, { left: -Infinity, right: Infinity, widened: true });
    }
  }
  for (const card of cards.filter((c) => Number.isFinite(c.left) || Number.isFinite(c.right))) {
    if (edge.bottom - card.bottom < POINTER_TALL_PX) card.bottom = Infinity;
    if (card.top - edge.top < POINTER_TALL_PX) card.top = -Infinity;
  }
  // Where the way from the middle of the free map to what it points to
  // reaches the edge of the screen (what is on the screen under a card:
  // where it is). Where that is under a card, the card goes round it
  // instead, step for step, to the card's inner side: round the header card
  // or short details as seen from beyond their outer corner, so that the
  // stretch of the screen's edge they cover is laid along their inner
  // sides, each part to the nearer one; from a card across the screen or
  // down all of a side, straight out. So the card follows the edge of the
  // screen up to a card, and from there goes round that card, without a
  // jump. The side it is on, as the way it faces into the seen map:
  // '-x' at the screen's right edge or a card's left side, '+x' at the
  // left edge or a card's right side, '-y' at the foot of the screen or a
  // card's top, '+y' at the top of the screen or a card's foot.
  const middle = { x: (room.left + room.right) / 2, y: (room.top + room.bottom) / 2 };
  const way = { x: at.x - middle.x, y: at.y - middle.y };
  const reach = (axis, low, high) => (way[axis] > 0 ? (high - middle[axis]) / way[axis] : way[axis] < 0 ? (low - middle[axis]) / way[axis] : Infinity);
  const [byX, byY] = [reach('x', edge.left, edge.right), reach('y', edge.top, edge.bottom)];
  const share = Math.max(0, Math.min(1, byX, byY));
  let spot = { x: middle.x + share * way.x, y: middle.y + share * way.y, side: share < 1 ? (byX < byY ? (way.x > 0 ? '-x' : '+x') : way.y > 0 ? '-y' : '+y') : null };
  const round = (card, { x, y }) => {
    const sides = [['left', '-x'], ['right', '+x'], ['top', '-y'], ['bottom', '+y']].filter(([key]) => Number.isFinite(card[key]));
    const upright = sides.filter(([key]) => key === 'left' || key === 'right');
    const level = sides.filter(([key]) => key === 'top' || key === 'bottom');
    if (upright.length === 1 && level.length === 1) {
      const [[keyX, sideX], [keyY, sideY]] = [upright[0], level[0]];
      const corner = { x: card[keyX], y: card[keyY] };
      // (seen from its outer corner moved on beyond the screen's edge across
      // its shorter way, twice its length that way: the stretch of the
      // screen's edge along its long side goes mostly straight across to
      // its inner side there, the last third round its inner corner to its
      // other one; the stretch along its short side to the end of that inner
      // side. Tall details: beside them at about the height of the point; the
      // header card: below it. A card about as tall as it is wide, from
      // between, so that details growing or shrinking move the card little)
      const out = { x: keyX === 'left' ? 1 : -1, y: keyY === 'top' ? 1 : -1 };
      const size = { x: out.x > 0 ? edge.right - corner.x : corner.x - edge.left, y: out.y > 0 ? edge.bottom - corner.y : corner.y - edge.top };
      const tall = Math.min(Math.max((size.y / size.x - 0.75) / 0.5, 0), 1);
      const from = { x: corner.x + out.x * size.x * (1 + 2 * tall), y: corner.y + out.y * size.y * (3 - 2 * tall) };
      const [dx, dy] = [x - from.x, y - from.y];
      const atUpright = dx ? from.y + ((corner.x - from.x) / dx) * dy : NaN;
      if ((atUpright - corner.y) * out.y >= 0) return { x: corner.x, y: atUpright, side: sideX };
      return { x: dy ? from.x + ((corner.y - from.y) / dy) * dx : x, y: corner.y, side: sideY };
    }
    const ways = sides.map(([key, side]) => (key === 'left' || key === 'right' ? { x: card[key], y, side, off: Math.abs(x - card[key]) } : { x, y: card[key], side, off: Math.abs(y - card[key]) }));
    return ways.length ? ways.reduce((best, next) => (next.off < best.off ? next : best)) : { x, y, side: null };
  };
  // (round a card as it is before one widened across the screen, which only
  // closes a gap: else details beside it would be passed round from that)
  let into = null;
  for (let pass = 0; pass <= cards.length; pass++) {
    const under = cards.filter((c) => c.left < spot.x && spot.x < c.right && c.top < spot.y && spot.y < c.bottom);
    const card = under.find((c) => !c.widened) ?? under[0];
    if (!card) break;
    [spot, into] = [round(card, spot), card];
  }
  // (on the screen and under nothing: the nearest edge)
  spot.side ??= [['-x', edge.right - spot.x], ['+x', spot.x - edge.left], ['-y', edge.bottom - spot.y], ['+y', spot.y - edge.top]].reduce((best, next) => (next[1] < best[1] ? next : best))[0];
  const across = spot.side === '-y' || spot.side === '+y';
  // Its width at most a share of the seen map's across where it is: beside
  // the header card on a wide screen what is between it and the details,
  // below it what is between the screen's edge and the details.
  let [from, to] = [edge.left, edge.right];
  for (const card of cards) {
    if (!(card.top < spot.y && spot.y < card.bottom)) continue;
    if (card.right <= spot.x + 0.5) from = Math.max(from, card.right);
    else if (card.left >= spot.x - 0.5) to = Math.min(to, card.left);
  }
  const wide = Math.floor((across ? POINTER_WIDE.across : POINTER_WIDE.side) * (to - from));
  if (pointed?.key !== target.key) {
    pointer.firstChild.replaceChildren(...target.shown());
    const name = t('map.pointer', { name: target.said });
    pointer.setAttribute('aria-label', name);
    pointer.title = name;
    pointed = { key: target.key, wide: null, size: null, goal: null, at: null, side: null };
  }
  if (pointed.wide !== wide) {
    pointer.style.maxWidth = `${wide}px`;
    pointed.wide = wide;
    pointed.size = null;
  }
  const notes = [...map.getContainer().querySelectorAll('.maplibregl-ctrl'), ...document.querySelectorAll('.tip:not([hidden]), .facing-hint:not([hidden])')]
    .map((node) => node.getBoundingClientRect())
    .filter((r) => r.width && r.height)
    .map((r) => inMap(r, POINTER_CLEAR_PX));
  let clear = [...cards, ...notes];
  pointer.hidden = false;
  pointed.size ??= [pointer.offsetWidth, pointer.offsetHeight];
  const [w, h] = pointed.size;
  // Its outer side on that edge, its middle there. Near the inner corner of
  // a card that it goes round, at the card's side close to its foot or at
  // its foot close to its side, the card's corner slides onto that corner,
  // so that it rounds it without a jump: below the header card, from its
  // middle there to its start at the corner, over the last of its width;
  // beside it, from its middle to its top, over the last of its height.
  // Where that is on a button or a note, the nearest place beside it, along
  // the edge where that is on the screen.
  const within = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high));
  let x = spot.side === '-x' ? spot.x - w : spot.side === '+x' ? spot.x : spot.x - w / 2;
  let y = spot.side === '-y' ? spot.y - h : spot.side === '+y' ? spot.y : spot.y - h / 2;
  const corner = into && { x: [into.left, into.right].find(Number.isFinite), y: [into.top, into.bottom].find(Number.isFinite) };
  if (corner?.x !== undefined && corner.y !== undefined) {
    if (across) x += Math.max(0, 1 - Math.abs(corner.x - spot.x) / w) * ((corner.x === into.right ? corner.x : corner.x - w) - x);
    else y += Math.max(0, 1 - Math.abs(corner.y - spot.y) / h) * ((corner.y === into.bottom ? corner.y : corner.y - h) - y);
  }
  x = within(x, edge.left, edge.right - w);
  y = within(y, edge.top, edge.bottom - h);
  // (of the ways off it, one on the screen and clear of everything else where
  // there is one: not from one button onto the next and back. A way onto
  // something else counts with its own next step, so that just below the
  // details it steps aside from the buttons there rather than going round
  // the details' far side)
  const meets = (px, py, r) => px < r.right && px + w > r.left && py < r.bottom && py + h > r.top;
  const hitAt = ([px, py]) => clear.find((r) => meets(px, py, r));
  const waysOff = ([px, py], hit) => [[hit.left - w, py], [hit.right, py], [px, hit.top - h], [px, hit.bottom]].filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
  const onScreen = ([px, py]) => px >= edge.left && px + w <= edge.right && py >= edge.top && py + h <= edge.bottom;
  const settled = (from) => {
    let place = from;
    for (let pass = 0; pass < 4; pass++) {
      const hit = hitAt(place);
      if (!hit) break;
      const ways = waysOff(place, hit);
      const free = ways.filter(onScreen);
      const open = free.flatMap((way) => (hitAt(way) ? waysOff(way, hitAt(way)).filter(onScreen) : [way])).filter((way) => !hitAt(way));
      if (!ways.length) break;
      place = (open.length ? open : free.length ? free : ways).reduce((best, next) => (far(next, place) < far(best, place) ? next : best));
    }
    return place;
  };
  const far = (one, other) => Math.hypot(one[0] - other[0], one[1] - other[1]);
  const start = [x, y];
  [x, y] = settled(start);
  // (no place as far from the cards as that which is clear of the buttons, as below the header card unfolded on a phone
  // held sideways: nearer to all of them, if there is one there, and the one it has while that is clear, so that it does
  // not hop between two as the map turns)
  if (hitAt([x, y])) {
    const apart = clear;
    const less = (by) => (r) => ({ left: r.left + by, top: r.top + by, right: r.right - by, bottom: r.bottom - by });
    clear = [...cardsOver.map(less(margin - POINTER_CLOSE_PX)), ...notes.map(less(POINTER_CLEAR_PX - POINTER_CLOSE_PX))];
    const has = !fresh && pointed.goal;
    const nearer = has && onScreen(has) && !hitAt(has) ? has : settled(start);
    if (hitAt(nearer)) clear = apart;
    else [x, y] = nearer;
  }
  // Not over the visitor, whom the map follows: above or below them, and on
  // the side where it is until the other is clearly nearer, so that a hand
  // that is not quite still does not have it hop to and fro.
  const own = state.follow && state.position ? ownBox() : null;
  let side = null;
  if (own && meets(x, y, own)) {
    const sides = [own.top - h, own.bottom].map((top, at) => ({ at, place: settled([x, top]) })).filter(({ place }) => onScreen(place) && !hitAt(place) && !meets(...place, own));
    const cost = ({ at, place }) => far(place, [x, y]) - (at === pointed.side ? POINTER_TALL_PX : 0);
    const best = sides.sort((one, other) => cost(one) - cost(other))[0];
    if (best) [[x, y], side] = [best.place, best.at];
  }
  pointed.side = side;
  // A jump of where it goes, as where the details grow or shrink under it:
  // it glides there from where it was, the rest of the way left as an
  // offset that comes down to nothing (by itself, frame by frame), so that
  // the glide ends on where it goes even as that moves on meanwhile. Not
  // where what it points to moved about as far, as in a quick pan: there it
  // goes along with the map. Not with reduced motion.
  const goal = [Math.round(x), Math.round(y)];
  const moved = pointed.at ? Math.hypot(at.x - pointed.at[0], at.y - pointed.at[1]) : 0;
  if (fresh) for (const glide of pointer.getAnimations()) glide.cancel();
  else if (pointed.goal && !calmMotion() && Math.hypot(goal[0] - pointed.goal[0], goal[1] - pointed.goal[1]) - moved > POINTER_TALL_PX) {
    const [offX = 0, offY = 0] = getComputedStyle(pointer).translate.split(' ').map((part) => parseFloat(part) || 0);
    const rest = [pointed.goal[0] + offX - goal[0], pointed.goal[1] + offY - goal[1]].map((px) => `${px}px`).join(' ');
    pointer.animate([{ translate: rest }, { translate: '0px 0px' }], { duration: POINTER_GLIDE_MS, easing: 'ease-out' });
  }
  [pointed.goal, pointed.at] = [goal, [at.x, at.y]];
  // The arrow at the end that faces it, turned as the way from the arrow to
  // it goes: straight up where it is straight above. It goes to the other
  // end only once what it points to is a quarter of the card past its
  // middle, so that the card does not turn over and back as that goes by
  // above or below it.
  const middleX = x + w / 2;
  const lean = fresh ? 0 : w / 4;
  const right = pointer.classList.contains('leftward') ? at.x > middleX + lean : at.x >= middleX - lean;
  pointer.classList.toggle('leftward', !right);
  pointer.style.transform = `translate(${goal[0]}px, ${goal[1]}px)`;
  const arrow = { x: right ? x + w - POINTER_ARROW_PX : x + POINTER_ARROW_PX, y: y + h / 2 };
  pointer.lastChild.style.transform = `rotate(${Math.atan2(at.y - arrow.y, at.x - arrow.x).toFixed(3)}rad)`;
}

/** Takes the card away; the keyboard on it goes on to the map, where what it pointed to now is, under the crosshair. */
function hidePointer() {
  if (pointer.hidden) return;
  const keys = document.activeElement === pointer && pointer.matches(':focus-visible');
  pointer.hidden = true;
  if (keys) map.getCanvas().focus();
}

/** The card pressed: the map glides back to what it points to, into the middle of the free map; a vehicle is followed again. */
function pointBack() {
  const target = pointerTarget();
  if (!target) return;
  // (the glide of a drag let go ends: the map is not to go on away from it meanwhile)
  map.stop();
  if (state.selection.type === 'trip') {
    keepInSight(state.selection, true);
    askDraw();
    return;
  }
  const { at, room } = target;
  const [x, y] = [(room.left + room.right) / 2, (room.top + room.bottom) / 2];
  const far = Math.hypot(at.x - x, at.y - y);
  // (as a glide to a vehicle, glideToChosen: quick, in one jump where motion is reduced or it is further than across the screen)
  const duration = calmMotion() || far > Math.hypot(viewSize.x, viewSize.y) ? 0 : Math.round(Math.min(SIGHT_GLIDE_MS[1], Math.max(SIGHT_GLIDE_MS[0], 1.5 * far)));
  const centre = map.project(map.getCenter());
  map.easeTo({ center: map.unproject([centre.x + at.x - x, centre.y + at.y - y]), duration });
}

// ---------- search ----------

// Stops, lines and towns are searched for in the browser, in a thread of
// its own (search-worker.js with search.js): what is typed is sent nowhere,
// and neither is the visitor's position, which puts what is around them
// first. The list of them is fetched when the field is first used.

const searchBox = $('search');
const searchField = $('search-field');
const searchResults = $('search-results');
const narrowScreen = matchMedia('(max-width: 720px)'); // as in style.css
// (a phone held sideways: the header card and the details stand side by side, as on a wide screen, over a low map)
const lowScreen = matchMedia('(pointer: coarse) and (max-height: 500px) and (min-width: 721px)'); // as in style.css
const lowSheet = matchMedia('(max-width: 720px) and (max-height: 500px)'); // as in style.css (a small phone held sideways)
let finder = null; // the thread that searches, once the field has been used
let finderHasList = false; // whether it has the list, as far as its answers say: until the first one it is loading it
let turn = 0; // the number of the question it was asked last
let nearTurn = 0; // … for the stops around a place, which are questions of their own (stopsNear)
const nearAsked = new Map(); // those not answered yet: their number, and what takes the answer

/**
 * A field to search in and what shows what was found for it: that of the
 * header card, and that of the question where to go in the details (#445).
 * The thread that searches is one for both.
 * @returns { field, results, note, found, active, turn }: its list and the
 *   note in its place; what choosing each of the results listed does; the one
 *   the arrow keys have reached, as an index into them, -1 for none; the
 *   number of what it asked last, 0 for nothing: an answer to an earlier
 *   question is too late; and what it lists, as listResults was told
 */
const searchIn = (field, results, note) => ({ field, results, note, found: [], active: -1, turn: 0, listed: [[], [], []] });
const cardSearch = searchIn(searchField, searchResults, $('search-note'));
let goalSearch = null; // that of the question where to go or where from, once it has been asked: see "where to?"

/** What the field is for, in the field while it is empty and for a screen reader. */
const labelSearch = (text) => {
  searchField.placeholder = text;
  searchField.setAttribute('aria-label', text);
};

/** Starts the thread that searches, where it does not run yet. */
function startFinder() {
  if (finder) return;
  finder = new Worker('search-worker.js', { type: 'module' });
  finder.addEventListener('message', ({ data }) => answered(data));
  finder.addEventListener('error', (event) => {
    // (it could not be started, without a connection for one: the next letter starts it again)
    console.warn('search not started:', event.message);
    finder.terminate();
    finder = null;
    finderHasList = false;
    for (const done of nearAsked.values()) done(null);
    nearAsked.clear();
    answered({ turn, failed: true });
  });
}
// (with the names of the modes as the visitor reads them: "bus 33" is a line of the buses)
const modeNames = () => Object.fromEntries(DRAW_ORDER.map((mode) => [mode, t(`mode.${mode}`)]));

/**
 * The eight served stops nearest to a place as the crow flies, the nearest
 * first, each with its `metres` (stopsAround in nearby.js): found in the thread, with the list it
 * has, so that the place goes to no server.
 * @param except a stop to leave out: { name, lat, lon }
 * @returns a promise of them, of null where the list cannot be loaded
 */
function stopsNear({ lat, lon }, except) {
  startFinder();
  return new Promise((done) => {
    const of = ++nearTurn;
    nearAsked.set(of, done);
    finder.postMessage({ of, around: { lat, lon }, except: { name: except.name, lat: except.lat, lon: except.lon }, modeNames: modeNames(), lost: connectionLost() });
  });
}

/** Has the thread look for what was typed into a field; with nothing typed, it gets the list ready. */
function ask(search) {
  startFinder();
  // Near is where the visitor is, if they have it shown; else what the map
  // shows: its middle, and how far it reaches from there, half its diagonal
  // (#154). Neither leaves the browser: the search is here. What the map
  // shows comes along: the favourites on it are listed first (#257).
  const bounds = map.getBounds();
  const near = state.position
    ? { lat: state.position.lat, lon: state.position.lon }
    : { lat: bounds.getCenter().lat, lon: bounds.getCenter().lng, km: bounds.getSouthWest().distanceTo(bounds.getNorthEast()) / 2000 };
  const view = [bounds.getSouth(), bounds.getWest(), bounds.getNorth(), bounds.getEast()];
  // (stops alone where one is added to a board, or is one end of a journey, #430: not its other end, and one to go to not
  // for being near what the map shows)
  const { name, lat, lon } = (search === goalSearch && state.asking?.other) || {};
  const from = name === undefined ? null : { name, lat, lon };
  search.turn = ++turn;
  const limits = from || state.adding ? { towns: 0, lines: 0, stops: SEARCH_LIMIT } : { towns: TOWN_LIMIT, lines: LINE_LIMIT, stops: SEARCH_LIMIT };
  // (and the favourites, which come first, and are what it lists with nothing typed, with stations near the map below them;
  // and whether the connection is known to be lost: it searches the list it keeps then, without waiting for the network, #367)
  finder.postMessage({ turn, query: search.field.value, near: from && state.asking.end === 'goal' ? null : near, view, limits, modeNames: modeNames(), favourites, lost: connectionLost(), from, above: search === cardSearch && !state.adding && savedShown().length ? 1 : 0 });
}

/** The list the thread has is not the server's any more: it loads it again with the next question. */
function forgetSearchList() {
  finder?.postMessage({ forget: true });
  finderHasList = false;
}

/** Marks the result the arrow keys have reached, for the eye and for a screen reader; -1 for none. */
function setActive(search, index) {
  search.active = index;
  const { field, results } = search;
  const rows = [...results.querySelectorAll('[role="option"]')];
  rows.forEach((row, i) => row.setAttribute('aria-selected', String(i === index)));
  const row = rows[index];
  if (row) {
    field.setAttribute('aria-activedescendant', row.id);
    row.scrollIntoView({ block: 'nearest' });
  } else {
    field.removeAttribute('aria-activedescendant');
  }
}

/**
 * A name with its town below it in small print, where there is one to show:
 * that of a stop whose name does not say it, in the search and in the stops
 * of a trip (#246), and the district of a town where another town has the
 * name too (#24). Its row has the class in-town.
 */
const nameInTown = (name, town, props = {}) =>
  town ? el('span', { class: 'name', ...props }, [el('span', { class: 'stop', text: name }), el('span', { class: 'town', text: town })]) : el('span', { class: 'name', text: name, ...props });

/**
 * Shows the towns, the lines and the stops found below a field, or a note
 * in their place; with nothing typed, the favourites and the stations near
 * the map suggested below them (`nearby`, #257), and above them what the
 * question where from has of the visitor's own place (placeRows). Before all
 * of these what the visitor has kept (#476): the planned connections, as one
 * row that opens their list, and the favourite routes (`routes`); of both,
 * once something is typed, those that go from there or to there (keptFound).
 */
function listResults(search, towns, lines, stops, note = '', nearby = [], routes = []) {
  const { field, results } = search;
  const found = (search.found = []);
  search.listed = [towns, lines, stops, note, nearby, routes];
  const option = (choose, props, children) => {
    found.push(choose);
    return el('li', { id: `${results.id}-${found.length - 1}`, role: 'option', 'aria-selected': 'false', onclick: choose, ...props }, children);
  };
  // A favourite has a heart at the end of its row: a mark, not a button (#245).
  const heart = (item) => (item.favourite ? [el('span', { class: 'favourite', role: 'img', 'aria-label': t('search.favourite'), title: t('search.favourite') }, [icon(mdiHeart)])] : []);
  const stopRow = (stop, away = '') => {
    // The dots say what stops there, as the chips do.
    const dots = stop.modes.map((mode) => {
      const dot = el('span', { class: 'swatch' });
      dot.style.setProperty('--chip-color', `var(--mode-${mode})`);
      return dot;
    });
    // Below its name the town it is in, where the name does not say that: in small print, as a line has who runs it.
    // (what the dots say, for a screen reader: they say it by colour)
    const kinds = stop.modes.map((mode) => t(`mode.${mode}`));
    return option(() => (search === goalSearch ? chooseEnd(stop) : chooseStop(stop)), { class: stop.town ? 'in-town' : '', title: kinds.join(commaOf(language)) }, [el('span', { class: 'dots' }, dots), nameInTown(stop.name, stop.town), el('span', { class: 'spoken', text: `${commaOf(language)}${formatList(kinds)}${away ? commaOf(language) : ''}` }), ...(away ? [el('span', { class: 'away', text: away })] : []), ...heart(stop)]);
  };
  const { own, around } = search === goalSearch && !field.value.trim() ? placeRows(option, stopRow) : { own: [], around: [] };
  if (around.length) stops = stops.filter((stop) => !around.some((other) => sameStop(stop, other)));
  const context = drawing();
  const typed = field.value.trim();
  const kept = keptFound(search, routes);
  const bookmark = () => el('span', { class: 'sign bookmark' }, [icon(mdiBookmark)]);
  const savedRows = typed ? kept.planned.map((item) => option(() => { leaveSearch(''); openSavedOne(item.path); }, { class: 'in-town kept' }, [bookmark(), toDom(savedFound(item, context))]))
    : kept.planned.length ? [option(() => { leaveSearch(''); openSaved(); }, { class: 'in-town kept' }, [bookmark(), toDom(savedLine(kept.planned, context)), el('span', { class: 'more' }, [icon(mdiChevronRight)])])] : [];
  const routeRows = kept.routes.map((route) => option(() => chooseRoute(route), { class: 'route' }, [el('span', { class: 'sign' }, [icon(ROUTE_SIGN)]), el('span', { class: 'name', text: routeName(route) }), ...heart({ favourite: true })]));
  if (search === cardSearch) savedInSearch = savedLook(kept.planned, typed);
  // A town has a sign where a stop has its dots, and below its name its
  // district where another town has the name too (#24).
  const townRows = towns.map((town) => option(() => chooseTown(town), { class: `place${town.district ? ' in-town' : ''}` }, [
    el('span', { class: 'sign' }, [icon(mdiCityVariantOutline)]),
    nameInTown(town.name, town.district),
  ]));
  // A line begins with its name on the colour of its mode, as in the departures,
  // and as there with its kind where the lines found have the number in two
  // kinds, "Tram 10" and "Bus 10" (lineBadge, #322); a screen reader hears it
  // with its kind wherever the name is a number.
  const both = twoKinds([], lines.map(({ name, mode }) => ({ line: name, mode })));
  const lineRows = lines.map((line) => option(() => chooseLine(line), { class: 'line' }, [
    toDom(lineBadge(line.name, line.mode, context, both.has(line.name))),
    el('span', { class: 'name' }, [el('span', { class: 'to', text: line.to.join(' – ') }), el('span', { class: 'agency', text: line.agency })]),
    ...heart(line),
  ]));
  const stopRows = stops.map((stop) => stopRow(stop));
  const nearbyRows = nearby.map((stop) => stopRow(stop));
  // (each kind under its heading where more than one kind was found; the stations suggested always under theirs, which says why they are there)
  // (what is kept stands above them without one, until it is what was typed for)
  const keptRows = [...savedRows, ...routeRows];
  const kinds = [around, typed ? keptRows : [], towns, lines, stops, nearby].filter((list) => list.length).length;
  const heading = (list, text, always = false) => ((kinds > 1 || always) && list.length ? [el('li', { class: 'search-heading', role: 'presentation', text })] : []);
  results.replaceChildren(...own, ...(typed ? heading(keptRows, t('where.what')) : []), ...keptRows, ...heading(towns, t('search.towns')), ...townRows, ...heading(lines, t('search.lines')), ...lineRows, ...heading(stops, t('search.stops')), ...stopRows, ...heading(nearby, t('search.nearby'), true), ...nearbyRows);
  search.note.textContent = note;
  setActive(search, -1);
  // (where a stop is added to a board, what it is added to is said above, also before anything is typed)
  if (search === cardSearch) {
    searchBox.classList.toggle('open', found.length > 0 || note !== '' || state.adding !== null);
    fitSearchDrop();
  }
  // (the badges of the lines found as wide as the widest, so that their names stand in one column, as in the departures)
  results.style.removeProperty('--line-badge');
  const lineBadges = [...results.querySelectorAll('.line .badge')];
  if (lineBadges.length > 1) results.style.setProperty('--line-badge', `${Math.max(...lineBadges.map((node) => node.getBoundingClientRect().width))}px`);
  field.setAttribute('aria-expanded', String(found.length > 0));
}

/** What a visitor has kept that a field lists: of the planned connections and the favourite routes, that of the card, not where it adds a stop to a board; once something is typed, those it finds, a few of the first. */
function keptFound(search, routes) {
  if (search !== cardSearch || !search.turn || state.adding) return { planned: [], routes: [] };
  const typed = search.field.value.trim();
  if (!typed) return { planned: savedShown(), routes };
  const names = ({ from, to }) => [from ? from.name : t('place.mine'), from?.town, to.name, to.town].filter(Boolean);
  return { planned: foundIn(savedShown(), typed).slice(0, KEPT_LIMIT), routes: routes.filter((route) => namesMatch(typed, names(route))).slice(0, KEPT_LIMIT) };
}

function runSearch(search = cardSearch) {
  ask(search);
  // (with nothing typed the thread answers with the favourites and the stations near the map; until it has its list, there is nothing)
  if (!finderHasList) listResults(search, [], [], [], search.field.value.trim() ? t('search.loading') : '');
}

/** Shows what the thread found, unless something else has been typed since. */
function answered(data) {
  // (the stops around a place: for who asked for them, stopsNear)
  if (data.of !== undefined) {
    finderHasList = !data.failed;
    nearAsked.get(data.of)?.(data.failed ? null : data.stops);
    nearAsked.delete(data.of);
    return;
  }
  const { turn: of, failed = false, towns = [], lines, stops, nearby = [], routes = [] } = data;
  // (whatever it was asked: it has the list now, or has not)
  finderHasList = !failed;
  // (typed on meanwhile, or its field shut)
  const search = [cardSearch, goalSearch].find((each) => each?.turn === of);
  if (!search) return;
  const typed = search.field.value.trim() !== '';
  if (failed) listResults(search, [], [], [], typed ? t('search.failed') : '');
  else {
    const kept = keptFound(search, routes);
    const any = towns.length || lines.length || stops.length || kept.planned.length || kept.routes.length;
    listResults(search, towns, lines, stops, !typed || any ? '' : search === goalSearch ? t('where.none') : t('search.none'), nearby, routes);
  }
  if (search === goalSearch) sayFound(!failed && typed ? stops.length : 0);
}

// While the keyboard of a screen is up, the list of the search reaches down to
// above it, however large it is, and leaves a finger's room between them: a
// tap there, or anywhere outside the search, shuts the search and the
// keyboard and does nothing else (searchShut), whatever lies there, the map
// or the head of the details. Where there is not room for three rows and that
// strip, the strip gives way; the list never goes under the keyboard. Without
// a keyboard the list is as high as style.css has it, and a click outside it
// does what it does.
const KEYBOARD_ROOM_PX = 56;
let keyboardUp = false;
function fitSearchDrop() {
  const drop = searchBox.querySelector('.search-drop');
  const view = window.visualViewport;
  // (what the keyboard covers at the foot of the page; a bar of the browser that comes and goes is less)
  // (not a page zoomed in to read, whose view is as much smaller: the keyboard comes with the field's focus, at its scale)
  const typing = view && searchBox.classList.contains('open') && document.activeElement === searchField && Math.abs(view.scale - 1) < 0.01;
  const covered = typing ? Math.max(0, innerHeight - view.height - view.offsetTop) : 0;
  keyboardUp = covered >= 100;
  if (!keyboardUp) {
    drop.style.maxHeight = '';
    return;
  }
  const top = drop.getBoundingClientRect().top;
  const visible = view.offsetTop + view.height - top;
  drop.style.maxHeight = `${Math.floor(Math.max(Math.min(3 * 44, visible - 8), visible - KEYBOARD_ROOM_PX))}px`;
}
window.visualViewport?.addEventListener('resize', fitSearchDrop);
window.visualViewport?.addEventListener('scroll', fitSearchDrop);
// (the press that shuts it: its click goes nowhere, the map's included, whose tap is that very click)
document.addEventListener('pointerdown', (event) => {
  // (and that of the question where to go: a press beside the details)
  if (goalKeyboard && event.pointerType !== 'mouse' && document.activeElement === goalSearch.field && !panel.contains(event.target)) swallowClick();
  if (!keyboardUp || event.pointerType === 'mouse' || document.activeElement !== searchField || !searchBox.classList.contains('open') || searchBox.contains(event.target)) return;
  // (the keyboard goes with the field's focus; nor is it left on what was pressed, which did nothing)
  swallowClick();
}, true);

/**
 * The click of the press that has begun goes nowhere, the map's included,
 * whose tap is that very click: of a press that shuts the list of a search
 * a finger types into, and is not to do more. The focus goes from what has it
 * then, and the keyboard with it.
 */
function swallowClick() {
  const swallow = (click) => {
    stop();
    if (click.detail === 0) return;
    click.stopPropagation();
    click.preventDefault();
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  };
  const stop = () => {
    document.removeEventListener('click', swallow, true);
    removeEventListener('pointerdown', stop, true);
    removeEventListener('keydown', stop, true);
  };
  document.addEventListener('click', swallow, true);
  // (until that click; a press that moved, as one that pans the map, has none and shuts nothing, and then until the next
  // press or key, which are their own)
  setTimeout(() => {
    addEventListener('pointerdown', stop, true);
    addEventListener('keydown', stop, true);
  });
}

/** Shuts the list, and on a narrow screen the field with it. */
function closeSearch() {
  endAdding();
  // (an answer that is still to come would open it again)
  cardSearch.turn = 0;
  listResults(cardSearch, [], [], []);
  $('controls').classList.remove('searching');
}

/** What choosing any result begins with: the search is done with, and the map is no longer led by the visitor's position. */
function leaveSearch(text) {
  closeSearch();
  searchField.value = text;
  searchField.blur(); // a keyboard on the screen goes away
  // (following the visitor would bring the map straight back)
  if (state.follow) {
    state.follow = false;
    showLocating();
  }
}

function chooseLine(line) {
  leaveSearch(line.name);
  selectLine(line);
}

/** From where to where a favourite route goes, or from wherever the visitor is. */
const routeName = ({ from, to }) => towards(withItsTown(to, { t }), from ? withItsTown(from, { t }) : t('place.mine'));

/**
 * The connections of a favourite route (#476), from now; of one from wherever
 * the visitor is, from there, where that is known at once. Else the stop it
 * goes to opens, with the question where from over it, which looks for them
 * (askWhence).
 */
async function chooseRoute({ from, to }) {
  leaveSearch(routeName({ from, to }));
  if (from) {
    select('journeys', null, { start: from, goal: to });
    return;
  }
  const { moves, position } = state;
  if (position && !position.stale) {
    const found = await Promise.race([startNear(to), new Promise((done) => setTimeout(done, WHENCE_MS))]);
    if (state.moves !== moves || state.asking || stepBack) return;
    if (found?.start) {
      select('journeys', null, { start: found.start, goal: to, mine: found.mine });
      return;
    }
  }
  select('station', null, { at: to, whence: CAN_LOCATE });
}

/** The question where from over a stop that has just opened for a route from where the visitor is, looking for them at once. */
function askWhence(selection) {
  delete selection.whence;
  openWhere('start', startOf(selection.data), { by: 'whence', focus: false });
  askOwn(true);
}

/**
 * Shows a town: all its stations in view, with nothing opened (#24). What
 * was open is closed, so that the map is free for it.
 */
function chooseTown(town) {
  leaveSearch(town.name);
  if (!panel.hidden) closePanel();
  const [south, west, north, east] = town.box;
  bring(() => fitMap([[west, south], [east, north]], { padding: clearOfCards(), maxZoom: TOWN_ZOOM }));
}

function chooseStop(stop) {
  if (state.adding) {
    const { block } = state.adding;
    leaveSearch('');
    addBoardStop(stop, block);
    return;
  }
  leaveSearch(stop.name);
  // On a narrow screen the departures cover the lower half: the stop goes above the middle.
  map.flyTo({ center: [stop.lon, stop.lat], zoom: Math.max(map.getZoom(), SEARCH_ZOOM), offset: stopOffset() });
  if (backToAsked(stop)) return;
  // (the list has no ids: a stop of it is asked for by its place)
  select('station', null, { at: stop });
}

searchField.addEventListener('input', () => runSearch());
// (true while the page gives the keyboard focus back: the search field does not open the results of last time then, see
// closePanel, nor do the details bring a row into sight that is not, see fillPanel and showFocused)
let focusGivenBack = false;
searchField.addEventListener('focus', () => {
  // what is in the field from last time is typed over, and found again until then
  searchField.select();
  if (!focusGivenBack) runSearch();
});
/** The keys of a field that searches: the arrows go through what it found, Enter takes one of it. */
function searchKeys(search, event) {
  const { found, active } = search;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (!found.length) return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    setActive(search, active < 0 && step < 0 ? found.length - 1 : (active + step + found.length) % found.length);
  } else if (event.key === 'Enter') {
    // without the arrow keys it is the first one, the most likely; and the key does nothing else (a button of a board that gets the focus would take it as a press)
    event.preventDefault();
    const choose = found[Math.max(active, 0)];
    if (!choose) return;
    choose();
    // (the details that open get the focus, and not the start of the page; a stop added to a board has it on the board already)
    if (!panel.hidden && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
  }
}
searchField.addEventListener('keydown', (event) => {
  searchKeys(cardSearch, event);
  if (event.key !== 'Escape') return;
  // (and not the details as well, which the same key closes otherwise)
  event.stopPropagation();
  cancelSearch();
});

/** Whether the search is behind the button with the lens: in a folded card, and above a board on a narrow screen, as style.css has it. */
const searchBehindLens = () => (state.board !== null ? narrowScreen.matches : document.documentElement.dataset.fold !== undefined);

/**
 * Shuts the search without choosing anything. The focus stays in the field;
 * where the field goes with the search (searchBehindLens), it goes to the
 * button that opens it. Where the search was to add a stop to a board, it
 * goes back to the button that opened it.
 */
function cancelSearch() {
  const adding = endAdding();
  closeSearch();
  if (adding) focusBoard(adding.block === null ? 'add' : `merge:${adding.block}`);
  else if (searchBehindLens()) {
    searchField.blur(); // a keyboard on the screen goes away
    $('search-open').focus();
  }
}
// A click on a result must not take the focus from the field first: the list
// would be shut before the click arrives.
searchResults.addEventListener('mousedown', (event) => event.preventDefault());
searchBox.addEventListener('focusout', (event) => {
  if (!searchBox.contains(event.relatedTarget)) closeSearch();
});
$('search-open').addEventListener('click', () => {
  $('controls').classList.add('searching');
  searchField.focus();
});
$('search-close').addEventListener('click', cancelSearch);

// ---------- controls ----------

const chipCounts = new Map();

/**
 * A swipe that begins on an arrow of the row of chips moves the row all the
 * same: the arrows lie over it but are not in it, so the browser would not. A
 * tap stays a tap.
 */
function swipeFromArrow(arrow, row) {
  let swipe = null;
  arrow.addEventListener('pointerdown', (event) => {
    swipe = event.pointerType === 'touch' ? { id: event.pointerId, x: event.clientX, left: row.scrollLeft, moved: false } : null;
  });
  arrow.addEventListener('pointermove', (event) => {
    // (that finger alone: a mouse passing over the arrow afterwards moves nothing)
    if (!swipe || event.pointerId !== swipe.id) return;
    const by = swipe.x - event.clientX;
    if (!swipe.moved && Math.abs(by) < 8) return;
    swipe.moved = true;
    const wanted = swipe.left + by;
    row.scrollTo({ left: wanted, behavior: 'instant' });
    // (past the end the row stays there, and the way back begins where the finger is now)
    if (Math.abs(row.scrollLeft - wanted) > 1) Object.assign(swipe, { x: event.clientX, left: row.scrollLeft });
  });
  arrow.addEventListener('pointercancel', () => { swipe = null; });
  // (the click that may end a swipe is not a tap on the arrow)
  arrow.addEventListener('click', (event) => {
    if (swipe?.moved) event.stopImmediatePropagation();
    swipe = null;
  }, true);
}

/**
 * Shows where the row of chips goes on. On a narrow screen it is one row that
 * scrolls sideways (style.css): each of the two arrows is there while chips
 * are out of sight on its side, and moves the row that way.
 */
function watchChipRow(row, back, on) {
  const update = () => {
    // (right to left a row scrolls from 0 down to below zero)
    const along = Math.abs(row.scrollLeft);
    back.hidden = along < 1;
    // (2 px: the browser rounds the two widths, each for itself, but not how far the row is scrolled. Where a pixel of the
    // page is 2.625 of the screen, as on many phones, the row at its very end is up to 1.1 px short of it by these numbers.)
    on.hidden = row.scrollWidth - row.clientWidth - along < 2;
  };
  const move = (direction) => row.scrollBy({ left: direction * row.clientWidth * 0.7 * (rightToLeft() ? -1 : 1) });
  back.addEventListener('click', () => move(-1));
  on.addEventListener('click', () => move(1));
  row.addEventListener('scroll', update, { passive: true });
  swipeFromArrow(back, row);
  swipeFromArrow(on, row);
  // A chip that gets the keyboard's focus is to be seen whole and clear of the
  // arrows (the scroll-padding of the row); left to themselves, browsers are
  // content with a part of it. Not one that a finger or the mouse is on: it
  // would move away between press and release, and the tap would miss it.
  row.addEventListener('focusin', (event) => {
    if (event.target.matches(':focus-visible')) event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  // The row gets wider or narrower with the window, what is in it with the numbers on the chips.
  const sizes = new ResizeObserver(update);
  for (const node of [row, ...row.children]) sizes.observe(node);
  update();
}

function buildControls() {
  showLanguageRow();

  // The chips are in the page as it comes, each switched on (index.html):
  // the card can show before this has run. Here they get what they do.
  const container = $('modes');
  for (const mode of MODES) {
    const chip = container.querySelector(`[data-mode="${mode}"]`);
    const count = chip.querySelector('.count');
    count.textContent = formatNumber(0);
    chipCounts.set(mode, count);
    chip.setAttribute('aria-pressed', String(state.enabled.has(mode)));
    chip.addEventListener('click', () => {
      if (state.enabled.has(mode)) state.enabled.delete(mode);
      else state.enabled.add(mode);
      chip.setAttribute('aria-pressed', String(state.enabled.has(mode)));
      saveSetting('hiddenModes', MODES.filter((other) => !state.enabled.has(other)));
      updateStatus();
      draw();
      // (the answers hold the kinds that are on, and no others: asked for again at once)
      if (state.loaded) poll();
    });
  }
  watchChipRow(container, $('modes-back'), $('modes-on'));

  const from = (seconds) => t('delay.from', { minutes: seconds / 60 });
  const legend = [['early', t('delay.early')], ['ok', t('delay.onTime')], ['minor', from(DELAY_MINOR_S)], ['major', from(DELAY_MAJOR_S)], ['severe', from(DELAY_SEVERE_S)], ['none', t('delay.none')]];
  $('delay-legend').append(...legend.map(([delay, text]) => el('li', {}, [el('span', { class: 'swatch', data: { delay } }), text])));

}

let shownRealtime = null; // the realtime state the card showed last (updateStatus)

function updateStatus() {
  // (without a connection, no numbers: its vehicles leave the map as their known ways end, see "a connection lost"; the
  // line of the count goes then, and the card's band says why. Before the first answer it keeps its "Connecting …".)
  if (!state.online) {
    for (const [, node] of chipCounts) node.textContent = '';
    if (state.polled) $('vehicle-count').hidden = true;
    return;
  }
  // The numbers refer to the whole area, not just the map section in view. The count is that of all kinds, also of
  // those switched off: they are under way all the same, and the chips say how many of each.
  const counts = state.counts;
  let total = 0;
  for (const count of Object.values(counts)) total += count;
  // (written only where it changes: this runs every second, and a screen reader takes each change of the page anew)
  const count = $('vehicle-count');
  const said = t('line.vehicles', { count: total });
  count.hidden = false;
  if (count.textContent !== said) count.textContent = said;
  for (const [mode, node] of chipCounts) node.textContent = formatNumber(counts[mode] ?? 0);
  // A chip for each kind the timetable has, and for no other: the page came
  // with those of the timetable the server had then (server/lib/page.js).
  if (state.kinds) for (const [mode, node] of chipCounts) node.parentElement.hidden = !state.kinds.includes(mode);

  // Without realtime data all positions are by the timetable alone. While it
  // may still be on its way the vehicles and the departures say "?"; after
  // that the card says it as a warning.
  const realtime = realtimeState();
  // (the vehicles say it too, with their flags (flagOf): drawn anew when it changes, which between two answers happens here first)
  if (realtime !== shownRealtime) askDraw();
  shownRealtime = realtime;
  // (only an outage is said, in the card's band: while all is well the card says nothing)
  $('status').dataset.state = { live: 'live', waiting: 'schedule', outage: 'outage' }[realtime];
  $('status-text').textContent = realtime === 'outage' ? t('status.outage') : '';
}

/** How old the realtime data in use is, in whole seconds; null without any. */
function realtimeAge() {
  return state.realtimeAt === null ? null : Math.max(0, Math.round(now() - state.realtimeAt));
}

/**
 * Where the page stands with realtime data: 'live' with current data. Without,
 * 'waiting' while it may still come – the server fetches the feed only while
 * somebody looks, so the first answers after opening the page or coming back
 * to it are without – and 'outage' once the server has had it and it is gone
 * or old, or it has not come in REALTIME_GRACE_MS. Data that is old when it
 * comes means that its provider has stopped renewing the feed: there is
 * nothing to wait for then. Once said, an outage stays until current data
 * come, also over a pause (startAsking).
 */
function realtimeState() {
  const age = realtimeAge();
  if (age !== null && age < LIVE_MAX_AGE_S) return 'live';
  return state.hadRealtime || Date.now() - state.askingSince > REALTIME_GRACE_MS ? 'outage' : 'waiting';
}

/** The page begins to ask for vehicles, or does so again after a pause: realtime data may take a while. */
function startAsking() {
  // (that there are no delay data, where the last answer said so, stays until current data come rather than turning
  // into "loading" and back; by the last answer, not by the clock, which goes on while the page is hidden)
  if (state.saidOutage) return;
  state.askingSince = Date.now();
  // (what the last answer before the pause said does not count: until the next one, the page waits)
  state.hadRealtime = false;
}

function renderBanner() {
  const banner = $('banner');
  const text = state.note ?? state.banner ?? '';
  // It is an alert: written only when it changes, so that it is read out once.
  if (banner.textContent !== text) banner.textContent = text;
  banner.hidden = !text;
}

/**
 * What the visitor has to know for as long as it is so; null takes it away.
 * Not that the connection is lost: the card says that, and the map goes on
 * with what it has (#382).
 * @param ofServer whether it says what the server said of its timetable, which a lost connection takes away
 */
function showBanner(message, ofServer = false) {
  state.banner = message;
  state.bannerOfServer = Boolean(message) && ofServer;
  renderBanner();
}

let noteTimer = null;
/** A note on something the visitor just did: it takes the place of the banner and goes away by itself. */
function showNote(message) {
  state.note = message;
  renderBanner();
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => {
    state.note = null;
    renderBanner();
  }, NOTE_MS);
}

/** What to tell the visitor while the server has no timetable yet, by the state and step of its 503 answer. */
function loadingText({ state: phase, step }) {
  if (phase === 'error') return t('loading.error');
  if (phase === 'starting') return t('loading.starting');
  if (step === 'download') return t('loading.download');
  if (step === 'import') return t('loading.import');
  if (step === 'routes') return t('loading.routes');
  return t('loading.timetable');
}

// ---------- the one tip ----------

// Once per browser, on landing at the address of a stop, one line above its
// departures says that a departure leads to its vehicle (#226): the thing a
// visitor from a search engine cannot guess. Not in a display, on a board,
// while a stop is added to one, or while a notice, a dialog or the settings
// are up, nor on a visit that offers another language: one bubble at a time.
// It goes with the next tap, click or key, or after a while.
const tip = $('tip');
const TIP_MS = 9000;
let tipTimer = null;
let tipWaiting = false; // offered before the map had its buttons, and given once they are there

function offerTip() {
  // (not while the connection is lost: it says that the map shows the vehicle, #382; at a later landing at a stop)
  if (ASKED || state.display || state.board !== null || state.adding || state.asking || state.banner || state.note || OFFERING || UNDO || connectionLost()) return;
  if (aboutDialog.open || notesDialog.open || choiceDialog.open || leaveDialog.open || travelDialog.open || settingsButton.getAttribute('aria-expanded') === 'true') return;
  if (loadSetting('tipped', false) === true) return;
  // (not before the map has its buttons: it goes beside them, see placeBubble; a page sent with its stop is drawn before)
  tipWaiting = !map.getContainer().querySelector('.maplibregl-ctrl-bottom-right > .maplibregl-ctrl-group');
  if (tipWaiting) return;
  tip.textContent = matchMedia('(pointer: coarse)').matches ? t('tip.departure') : t('tip.departureMouse');
  tip.hidden = false;
  placeBubble(tip);
  // (where the sheet has risen so high that it leaves no room for it, not now: on another landing at a stop)
  if (tip.style.visibility === 'hidden') {
    tip.hidden = true;
    return;
  }
  saveSetting('tipped', true);
  tipTimer = setTimeout(hideTip, TIP_MS);
}

/**
 * Puts a bubble (the tip, the offer of a language, the line on the map, the
 * map's keys) where it is seen and covers nothing: neither the header card
 * nor the details nor the map's buttons. Where it has no room, the offer of a
 * language tries again in one row (style.css), and beside the details on a
 * phone held sideways it does so first, as there is little map; where that has
 * none either, it stays out of sight until there is some (placeBubbles).
 * @param settled whether the details have come to rest: then right above
 *   them however high they are, as for the line on the map (mapNote)
 */
function placeBubble(bubble, { settled = false } = {}) {
  // (the way back, once pressed, says what has come of it to a visitor who waits for that: in full, whatever it covers)
  const tells = bubble === offer && offerTells;
  const low = lowScreen.matches && !panel.hidden && state.board === null;
  const fits = (bubble !== offer || tells ? [false] : low ? [true, false] : [false, true]).some((inOneRow) => {
    bubble.classList.toggle('one-row', inOneRow);
    return putBubble(bubble, settled);
  });
  if (!fits && !tells) bubble.style.visibility = 'hidden';
}

/** The bubbles that are up, put anew: the details, the header card, the map's buttons or the window have changed. */
function placeBubbles() {
  if (!mapNoteNode.hidden) placeBubble(mapNoteNode, { settled: true });
  const waited = offerWaits();
  // (one that waits goes on waiting while a board is up: it would come over its departures)
  if (offer.hidden || (waited && state.board !== null)) return;
  placeBubble(offer);
  // (in sight only now: said anew, for a screen reader to read it out)
  if (waited && !offerWaits()) $('offer-text').textContent = `${$('offer-text').textContent}`;
}

/**
 * Puts a bubble in the form it has, and says whether it has room there. On a
 * phone above the details, which may still be gliding up (as in
 * clearOfCards), beside the map's buttons there, and only where the details
 * leave some map below the header card; else at the foot of the map: in the
 * middle where no details are open, if it covers nothing there, or in the
 * widest room between the details, the map's buttons and, where it does not
 * fit below it, the header card. Above the credits where they are open: on a
 * phone they take three lines.
 */
function putBubble(bubble, settled) {
  bubble.style.bottom = '';
  bubble.style.left = '';
  bubble.style.maxWidth = '';
  bubble.style.visibility = '';
  const open = !panel.hidden && state.board === null;
  const details = open ? panel.getBoundingClientRect() : null;
  const credits = map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.getBoundingClientRect();
  // (closer to them beside open details, which leave the least room)
  const above = credits?.height ? viewSize.y - credits.top + (open ? BUBBLE_GAP_PX : 10) : 0;
  if (above > parseFloat(getComputedStyle(bubble).bottom)) bubble.style.bottom = `${above}px`;
  if (state.board !== null) return true;
  const card = $('controls').getBoundingClientRect();
  if (narrowScreen.matches) {
    // (beside the map's buttons, which stand at the foot of the map or above the details)
    besideMapButtons(bubble);
    if (open) bubble.style.bottom = `${viewSize.y - (settled || panel.classList.contains('sized') ? details.top : Math.min(details.top, viewSize.y * (1 - SHEET_MIDDLE))) + 10}px`;
    // (below the card by as much as it is above the sheet, where there is one)
    return bubble.getBoundingClientRect().top >= card.bottom + (open ? 10 : BUBBLE_GAP_PX);
  }
  const buttons = mapButtonBoxes();
  const clear = () => {
    const box = bubble.getBoundingClientRect();
    return box.top >= 0 && ![card, ...buttons].some((other) => box.left < other.right && box.right > other.left && box.top < other.bottom + BUBBLE_GAP_PX && box.bottom > other.top);
  };
  if (!open && clear()) return true;
  const mirrored = rightToLeft();
  const left = (open && mirrored ? details.right : notch('left')) + 16;
  const right = open && !mirrored ? details.left - 10 : viewSize.x - notch('right') - 16;
  return [...roomsBetween(left, right, buttons), ...roomsBetween(left, right, [card, ...buttons])].some(([from, to]) => {
    bubble.style.left = `${(from + to) / 2}px`;
    bubble.style.maxWidth = `${to - from}px`;
    return clear();
  });
}
/** What the notch of a phone held sideways takes of an edge of the map, 'left' or 'right', in px. */
const notch = (side) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(`--safe-${side}`)) || 0;
// (how far a bubble stays from the header card at least, and the narrowest room in which its text still reads as one)
const BUBBLE_GAP_PX = 6;
const BUBBLE_ROOM_PX = 210;

/** What boxes leave between left and right, the widest first, as [from, to]: without what is too narrow for a bubble. */
function roomsBetween(left, right, boxes) {
  const rooms = [];
  let from = left;
  for (const box of [...boxes].sort((a, b) => a.left - b.left)) {
    rooms.push([from, Math.min(right, box.left - 10)]);
    from = Math.max(from, box.right + 10);
  }
  rooms.push([from, right]);
  return rooms.filter(([a, b]) => b - a >= BUBBLE_ROOM_PX).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]));
}

/** Where the map's buttons are: without those hidden for want of room, which leave theirs (clearMapButtons). */
const mapButtonBoxes = () => [...map.getContainer().querySelectorAll('.maplibregl-ctrl-bottom-right > .maplibregl-ctrl-group')]
  .filter((group) => group.style.visibility !== 'hidden')
  .map((group) => group.getBoundingClientRect()).filter((box) => box.width > 0);

/**
 * A bubble beside the map's buttons in their corner: in the middle of the
 * room they leave, so that none of them is covered while it is up.
 */
function besideMapButtons(bubble) {
  const buttons = mapButtonBoxes();
  if (!buttons.length) return;
  const right = Math.min(viewSize.x, ...buttons.map((box) => box.left)) - 10;
  bubble.style.left = `${(16 + right) / 2}px`;
  bubble.style.maxWidth = `${right - 16}px`;
}

// The map without a connection: its vehicles leave it as their known ways
// end (draw). The card says that the connection is lost, and open details in
// their head; nothing covers the map (#382). Once none is left there but the
// open trip's own, a quiet line on the map says that they load once it is
// back, with details open or without.
// One bubble at a time: not while the tip or the offer of a language is up.
const mapNoteNode = $('map-note');
let mapNoteText = null;

/** Shows the line on the map, or hides it: after each frame, with how many vehicles are still on it (draw). */
function mapNote(left, selection) {
  // (only where the connection is lost: not while the page waits for its first answers, nor while the server loads its
  // timetable, nor once an answer has come back; on the map alone, or where the head of the details says it, #382. Of
  // the kinds shown, and not where none is, as it would say that vehicles come: by the chips the card has, as the kinds
  // of none are not on the map; an open line's vehicles and a connection's show whatever is chosen)
  const kinds = () => selection?.type === 'line' || ofJourney(selection) || [...chipCounts].some(([mode, node]) => state.enabled.has(mode) && !node.parentElement.hidden);
  const lost = state.lost && (panel.hidden || Boolean(selection?.failing)) && state.board === null && !state.display && tip.hidden && (offer.hidden || offerWaits()) && kinds();
  const text = lost && (left.all === 0 || (selection?.type === 'trip' && left.all === left.open)) ? t('map.vehiclesLoad') : null;
  if (text === mapNoteText) return;
  mapNoteText = text;
  mapNoteNode.hidden = text === null;
  if (text === null) return;
  mapNoteNode.textContent = text;
  placeBubble(mapNoteNode, { settled: true });
}

function hideTip() {
  clearTimeout(tipTimer);
  tip.hidden = true;
}
// (the next touch, click or key: also a finger that drags the sheet or the map, which ends in no click)
for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => tip.hidden || hideTip(), true);
addEventListener('resize', () => tip.hidden || hideTip());

// ---------- the offer of a language ----------

// An address may ask for a language (?lang=en: a link someone shared, or
// one a search engine found) that is not the one the visitor's browser asks
// for (#287). Once what the address names is open, a bubble in the browser's
// language offers to switch to it, which is choosing it in the settings. Its
// ✕, a tap or a drag elsewhere or Escape put it away for the visit; "Don't
// ask again" for good (not offered where the browser keeps nothing). Not in a
// display or on a board, not while a dialog or the settings are up, and not
// where a language was chosen in the settings. It waits for an answer: no
// timer, and the keyboard reaches its buttons first (index.html). Once a visit.
//
// The same bubble is the way back after a language chosen in the list (#392)
// that the browser asks for none like: in the language the way back leads to,
// which the choice loaded and left for this start (UNDO), and on a board too.
const offer = $('offer');
const OFFERED = languageToOffer();
const OFFERING = Boolean(OFFERED) && !OPENED_AS_DISPLAY && loadSetting('offerLanguage', true) !== false;
let offerMade = false;
// (whether the way back says what has come of pressing it: goBack)
let offerTells = false;
// (the way back while its bubble is up)
let undoShown = null;
// (where a chain of choices began: one made after another in this visit goes back to where the first began, also once
// a tap or a drag elsewhere has put the bubble away; its ✕, Escape and Back end the chain)
let chainOrigin = UNDO?.origin ?? null;

async function offerLanguage() {
  if (offerMade || (!OFFERING && !UNDO) || (state.board !== null && !UNDO)) return;
  if (aboutDialog.open || notesDialog.open || choiceDialog.open || leaveDialog.open || travelDialog.open || languagesDialog.open || settingsButton.getAttribute('aria-expanded') === 'true') return;
  offerMade = true;
  if (UNDO) {
    showOffer(UNDO.back, UNDO.texts.now, UNDO.texts.back, null, UNDO.texts.close);
    undoShown = UNDO;
    return;
  }
  const texts = await textsOf(OFFERED).catch(() => null);
  if (!texts) return;
  showOffer(OFFERED, t('offer.text', {}, texts), t('offer.switch', {}, texts), storageWorks() ? t('offer.never', {}, texts) : null, t('panel.close', {}, texts));
}

/** The bubble, in a language: what it says, its button, "Don't ask again" (or null for none) and the name of its ✕. */
function showOffer(code, text, switchText, neverText, closeText) {
  offer.lang = code;
  offer.dir = textDirection(code);
  $('offer-switch').textContent = switchText;
  $('offer-never').textContent = neverText ?? '';
  $('offer-never').hidden = !neverText;
  for (const attribute of ['aria-label', 'title']) $('offer-close').setAttribute(attribute, closeText);
  offer.hidden = false;
  // (after it is there, so that a screen reader reads it out)
  $('offer-text').textContent = text;
  placeBubble(offer);
}

/** Whether the bubble is up but out of sight, for want of room (placeBubble). */
const offerWaits = () => offer.style.visibility === 'hidden';

function hideOffer() {
  // (the keyboard where it can go on: the bubble had it as the first stop of the page)
  if (offer.contains(document.activeElement)) settingsButton.focus();
  offer.hidden = true;
  offerTells = false;
  undoShown = null;
}
/** Puts the bubble away for good: its ✕ and Escape, which end a chain of choices as well. */
function dismissOffer() {
  chainOrigin = null;
  hideOffer();
}
$('offer-switch').addEventListener('click', () => (undoShown ? goBack(undoShown) : chooseLanguage(OFFERED, true)));
$('offer-never').addEventListener('click', () => {
  saveSetting('offerLanguage', false);
  hideOffer();
});
$('offer-close').addEventListener('click', dismissOffer);
// (as it begins, a tap or a drag of the map or the sheet: what it was for happens all the same; not while the bubble is
// out of sight for want of room, as the tap that closes the details is what gives it some)
document.addEventListener('pointerdown', (event) => offer.hidden || offerWaits() || offer.contains(event.target) || hideOffer(), true);
document.addEventListener('keydown', (event) => {
  if (offer.hidden || event.key !== 'Escape') return;
  // (an Escape meant for a dialog or the settings goes there, unless the bubble has the keyboard)
  const under = aboutDialog.open || notesDialog.open || choiceDialog.open || leaveDialog.open || travelDialog.open || languagesDialog.open || !settings.hidden;
  if (under && !offer.contains(document.activeElement)) return;
  // (out of sight, under a sheet risen high or the keys of the map: Escape is for what is seen, and the bubble stays for
  // when there is room for it again)
  if (getComputedStyle(offer).visibility === 'hidden') return;
  // (the bubble is on top: Escape is for it, not for what is under it)
  event.stopPropagation();
  dismissOffer();
}, true);

/** The way back after a choice: the language there was before it, its texts loaded first, as a choice does. */
async function goBack(undo) {
  const tell = (text) => {
    $('offer-text').textContent = text;
    offerTells = true;
    placeBubble(offer);
  };
  const slow = setTimeout(() => tell(undo.texts.loading), SLOW_MS);
  const loaded = await withinTry(textsOf(undo.back));
  clearTimeout(slow);
  // (put away meanwhile: nothing happens)
  if (offer.hidden || undoShown !== undo) return;
  if (!loaded) {
    tell(undo.texts.offline);
    return;
  }
  chainOrigin = null;
  keepLanguage(undo.origin.stored);
  loadAgain();
}

/** What a promise comes to within the time the page tries (TRY_MS), or null where it fails or takes longer. */
const withinTry = (promise) => Promise.race([promise, new Promise((resolve) => setTimeout(resolve, TRY_MS, null))]).catch(() => null);

/**
 * Loads the page again at its address, without a language asked for there:
 * in the language kept in the browser, else the browser's. The step in the
 * history keeps what it holds (the way back, the view of a stop).
 */
function loadAgain(asked = null) {
  const query = new URLSearchParams(location.search);
  if (asked) query.set('lang', asked);
  else query.delete('lang');
  const search = query.toString();
  history.replaceState(history.state, '', `${location.pathname}${search ? `?${search}` : ''}${location.hash}`);
  location.reload();
}

// ---------- how it works ----------

// How the page comes by what it shows, for whoever asks: a dialog over the
// page, its text in index.html. The browser keeps the keyboard inside it while
// it is open, closes it on Escape and gives the focus back to the button it
// was opened with.
const aboutDialog = $('about');
$('about-open').addEventListener('click', () => openOnText(aboutDialog));

// A dialog that says something (how it works, the notes) opens on its text,
// from its start: the keys that page through a text scroll it, Space too,
// and a screen reader reads it from its title. Where it is longer than the
// dialog, the text is a stop of the keyboard of its own (WCAG 2.1.1), with
// its ring as a frame inside the dialog's edge (style.css). The one of the
// directions to choose (#choice) is its choices, and opens on its button.
const scrollStop = (text) => { text.tabIndex = text.scrollHeight > text.clientHeight + 1 ? 0 : -1; };
function openOnText(dialog) {
  const text = dialog.querySelector('.dialog-body');
  dialog.showModal();
  text.scrollTop = 0;
  scrollStop(text);
  text.focus({ preventScroll: true });
}
const textStops = new ResizeObserver((entries) => { for (const entry of entries) scrollStop(entry.target); });
for (const id of ['about', 'notes']) textStops.observe($(id).querySelector('.dialog-body'));
closesByClick(aboutDialog, $('about-close'));
// (what the map can do: with a mouse, what is tapped on a phone is clicked)
if (!matchMedia('(pointer: coarse)').matches) {
  $('use-vehicle').textContent = t('about.useVehicleMouse');
  $('use-stop').textContent = t('about.useStopMouse');
  $('use-departure').textContent = t('about.useDepartureMouse');
  $('use-modes').textContent = t('about.useModesMouse');
  $('use-favourite').textContent = t('about.useFavouriteMouse');
  $('use-bookmark').textContent = t('about.useBookmarkMouse');
}
// (what is saved: how to keep it, for those whose browser forgets it, #475)
const forgets = safariForgets(navigator, navigator.standalone === true || matchMedia('(display-mode: standalone)').matches);
if (forgets) {
  $('about-forgets').textContent = forgets === 'mac' ? t('about.keptMac') : t('about.keptPhone', { share: forgets === 'menu' ? t('about.keptShareMenu') : t('about.keptShare') });
  $('about-forgets').hidden = false;
}

/** A dialog closes with its button, and with a click beside it. */
function closesByClick(dialog, button) {
  button.addEventListener('click', () => dialog.close());
  // (a click beside it lands on the dialog itself: what it says fills it, see .dialog-body in style.css)
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}

// ---------- settings ----------

// What a visitor can set for themselves: a small box at the gear in the title
// row, which opens and shuts it. A click or a tap anywhere else shuts it too,
// and so does Escape (see the detail panel for the key).
const settings = $('settings');
const settingsButton = $('settings-open');
// (what in the details opens them as well, found anew, as the details are drawn anew: the gear of a board that fills the screen, #438)
let settingsFrom = null;

function showSettings(open) {
  // (the clock is one on a board: chosen while one is open)
  if (open) $('clock-setting').hidden = state.board === null;
  // (opened by the gear of a board: the keyboard back to it as they close)
  const opener = settingsFrom && panel.querySelector(settingsFrom);
  const back = !open && opener && (settings.contains(document.activeElement) || document.activeElement === document.body);
  if (!open) settingsFrom = null;
  settings.hidden = !open;
  for (const button of [settingsButton, boardGear]) button.setAttribute('aria-expanded', String(open));
  if (back) opener.focus({ preventScroll: true });
  // (the way back after a choice waits for the settings to close, see offerLanguage)
  if (!open && UNDO) offerLanguage();
}
settingsButton.addEventListener('click', () => showSettings(settings.hidden));
// Where a board fills the screen, the card and its gear are out of sight: the
// board has a gear of its own, with the same settings below it (style.css).
const boardGear = $('panel-settings');
boardGear.addEventListener('click', (event) => {
  const open = settings.hidden;
  if (open) settingsFrom = '#panel-settings';
  showSettings(open);
  // (they are before it in the page: the next Tab would not lead to them)
  if (open) (event.detail === 0 ? languageOpen : settings).focus({ preventScroll: true });
});
// (as it begins, and before anything else hears of it: the map keeps some of what happens on it to itself)
document.addEventListener('pointerdown', (event) => {
  // (not for the list of languages, nor for what connections are searched with, which open over them and go back to them)
  // (nor for what opens and closes them itself)
  if (settings.hidden || [settings, settingsButton, boardGear, languagesDialog, travelDialog].some((node) => node.contains(event.target))) return;
  showSettings(false);
}, true);

// ---------- the list of languages ----------

// The first row of the settings names the language in use by its own name,
// and where the browser asks for no language like it, by its name in the
// browser's too: whoever picked a language they cannot read finds the way
// back behind the gear (#392). It opens the list of all: "Your languages"
// first, then the others in the order of their own names (languages.js),
// each with its name in the page's language below, and a search that finds
// a language by any of its names. A choice loads the language's texts before
// the page loads again in it, and leaves the way back for the next start
// where the browser asks for no language like it (the offer of a language).
const languagesDialog = $('languages');
const languageOpen = $('language-open');
const languagesSearch = $('languages-search');
const languagesList = $('languages-list');
const OWN_NAMES = new Map(LANGUAGES);
// (after a pause in typing, a screen reader hears how many languages are left)
const LANGUAGES_COUNT_MS = 600;
// (the codes of all the browser's languages, whether the page has them or not)
const browserCodes = () => (navigator.languages ?? []).map(primaryCode);

function showLanguageRow() {
  const name = $('language-name');
  name.textContent = OWN_NAMES.get(language) ?? language;
  name.lang = language;
  const first = browserCodes()[0];
  const said = first && !browserCodes().includes(language) ? nameAlone(language, first) : null;
  const also = $('language-also');
  also.hidden = !said || said === name.textContent;
  // (nothing for the row's name to read where it is hidden)
  also.textContent = also.hidden ? '' : said;
  if (said) also.lang = first;
}

closesByClick(languagesDialog, $('languages-close'));
// (by touch or by mouse and keys, from the pointer that began the tap: a click is not a pointer event in every browser)
let languagesOpenedBy = '';
languageOpen.addEventListener('pointerdown', (event) => { languagesOpenedBy = event.pointerType; });
languageOpen.addEventListener('keydown', () => { languagesOpenedBy = ''; });
languageOpen.addEventListener('click', () => openLanguages(['touch', 'pen'].includes(languagesOpenedBy)));
languagesDialog.addEventListener('close', () => {
  choosing = null;
  if (!settings.hidden) languageOpen.focus({ preventScroll: true });
});

/** Opens the list: by touch on the language in use, which keeps the phone's keyboard down; else on the search. */
function openLanguages(byTouch) {
  languagesSearch.value = '';
  renderLanguages();
  fitLanguages();
  languagesDialog.showModal();
  const current = languagesList.querySelector('[aria-current="true"]');
  if (byTouch && current) focusRow(current);
  else languagesSearch.focus();
  languagesList.scrollTop = 0;
}

// On a phone the list is a sheet as tall as the screen; while the keyboard is up, it ends above it.
function fitLanguages() {
  const view = window.visualViewport;
  const covered = view && narrowScreen.matches ? Math.max(0, innerHeight - view.height - view.offsetTop) : 0;
  languagesDialog.style.setProperty('--keyboard', `${Math.round(covered)}px`);
}
window.visualViewport?.addEventListener('resize', () => languagesDialog.open && fitLanguages());

let countTimer;
function renderLanguages() {
  const typed = languagesSearch.value;
  const preferred = navigator.languages ?? [];
  const { yours, more } = languageOrder(language, preferred);
  const searching = typed.trim() !== '';
  const found = (code) => languageFound(code, OWN_NAMES.get(code), typed, { page: language, preferred });
  // (headings only where the first group holds more than the language in use; while searching, the languages found in that order)
  const groups = searching ? [[null, [...yours, ...more].filter(found)]] : yours.length > 1 ? [[t('languages.yours'), yours], [t('languages.more'), more]] : [[null, [...yours, ...more]]];
  const focused = languagesList.contains(document.activeElement) ? document.activeElement.dataset.code : null;
  const nodes = [];
  for (const [heading, codes] of groups) {
    if (heading) nodes.push(el('h3', { class: 'rows-head', text: heading }));
    nodes.push(...codes.map(languageRow));
  }
  const rows = nodes.filter((node) => node.classList.contains('language-row'));
  if (!rows.length) nodes.push(el('p', { class: 'languages-none', text: t('languages.none') }));
  languagesList.replaceChildren(...nodes);
  // (one stop for Tab: the row in use, or the one that had the keyboard)
  const keep = rows.find((row) => row.dataset.code === focused);
  for (const row of rows) row.tabIndex = -1;
  const stop = keep ?? rows.find((row) => row.getAttribute('aria-current') === 'true') ?? rows[0];
  if (stop) stop.tabIndex = 0;
  keep?.focus({ preventScroll: true });
  clearTimeout(countTimer);
  countTimer = setTimeout(() => { $('languages-count').textContent = searching ? t('languages.count', { count: rows.length }) : ''; }, LANGUAGES_COUNT_MS);
}

/** A row: the language's own name, read in its own language, and below it its name in the page's; the one in use checked. */
function languageRow(code) {
  const own = OWN_NAMES.get(code);
  const other = secondName(code, own, language);
  const current = code === language;
  const names = el('span', { class: 'names' }, [el('bdi', { class: 'own', id: `language-own-${code}`, dir: 'auto', text: own })]);
  if (other) names.append(el('span', { class: 'other', id: `language-other-${code}`, lang: language, text: other }));
  // (where the browser keeps nothing, a language the address asks for holds only as far as the address goes)
  const notKept = current && fromAddress() && !storageWorks();
  if (notKept) names.append(el('span', { class: 'other', id: 'language-not-kept', lang: language, text: t('languages.notKept') }));
  const row = el('button', { type: 'button', class: 'language-row', lang: code, data: { code }, 'aria-labelledby': `language-own-${code}` }, [names]);
  const described = [other ? `language-other-${code}` : null, notKept ? 'language-not-kept' : null].filter(Boolean);
  if (described.length) row.setAttribute('aria-describedby', described.join(' '));
  if (current) {
    row.setAttribute('aria-current', 'true');
    const mark = icon(mdiCheck);
    mark.classList.add('check');
    row.append(mark);
  }
  row.addEventListener('click', () => chooseFromList(code));
  return row;
}

function focusRow(row) {
  for (const other of languagesList.querySelectorAll('.language-row')) other.tabIndex = other === row ? 0 : -1;
  row.focus();
  row.scrollIntoView({ block: 'nearest' });
}

languagesSearch.addEventListener('input', renderLanguages);
languagesSearch.addEventListener('keydown', (event) => {
  const rows = [...languagesList.querySelectorAll('.language-row')];
  if (!rows.length || !['ArrowDown', 'Enter'].includes(event.key)) return;
  event.preventDefault();
  // (Enter chooses only the one language left: else it goes to the first found, and a second Enter chooses that)
  if (event.key === 'Enter' && rows.length === 1) rows[0].click();
  else focusRow(rows[0]);
});
languagesList.addEventListener('keydown', (event) => {
  const rows = [...languagesList.querySelectorAll('.language-row')];
  const at = rows.indexOf(document.activeElement);
  const step = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[event.key];
  if (at < 0 || step === undefined) return;
  event.preventDefault();
  if (step < 0) languagesSearch.focus();
  else focusRow(rows.at(Math.min(step, rows.length - 1)));
});

// (the choice under way: a later tap takes its place, and closing the list ends it)
let choosing = null;

/**
 * Chooses a language from the list. The one in use closes the list, and is
 * kept where it came only from the address. Another one: its texts loaded
 * first, after a second with "Loading …" on its row, and without an answer
 * in time "Offline right now", and nothing changes. Then it is kept,
 * or where it is the browser's own the choice goes (the page follows the
 * browser again), and the page loads again in it. Where the browser asks for
 * no language like it, the way back goes with it: the bubble on the next
 * start, in the language it leads to, loaded with this one.
 */
async function chooseFromList(code) {
  if (code === language) {
    // (kept where the address alone asked for it: the offer of the browser's language is then answered too)
    if (fromAddress() && keepLanguage(code)) {
      offerMade = true;
      // (and an offer already up goes: it asks what has just been answered)
      if (!undoShown) hideOffer();
    }
    languagesDialog.close();
    return;
  }
  const ticket = {};
  choosing = ticket;
  const say = (text) => {
    if (choosing !== ticket) return;
    for (const note of languagesList.querySelectorAll('.row-state')) note.remove();
    // (on the row as it is now: typing meanwhile draws the list anew)
    languagesList.querySelector(`.language-row[data-code="${code}"] .names`)?.append(el('span', { class: 'other row-state', lang: language, text }));
    $('languages-count').textContent = text;
  };
  for (const note of languagesList.querySelectorAll('.row-state')) note.remove();
  const slow = setTimeout(() => say(t('panel.loading')), SLOW_MS);
  const kept = storageWorks();
  // (from where this choice begins: one made after another in this visit goes back to where the first began)
  const origin = chainOrigin ?? { stored: storedLanguage() };
  const back = origin.stored ?? browserLanguage();
  const offerBack = kept && !browserCodes().includes(code) && code !== back;
  const loaded = await withinTry(Promise.all([textsOf(code), offerBack ? textsOf(back) : null]));
  clearTimeout(slow);
  if (choosing !== ticket || !languagesDialog.open) return;
  if (!loaded) {
    say(t('languages.offline'));
    return;
  }
  if (!kept) {
    // (the browser keeps nothing: the language in the address, as far as it goes; the browser's own without one)
    loadAgain(code === browserLanguage() ? null : code);
    return;
  }
  if (offerBack) {
    const texts = loaded[1];
    const undo = {
      to: code,
      origin,
      back,
      texts: {
        now: t('languages.now', { language: nameIn(code, back) ?? OWN_NAMES.get(code) }, texts),
        back: t('languages.back', { language: nameIn(back, back) ?? OWN_NAMES.get(back) }, texts),
        loading: t('panel.loading', {}, texts),
        offline: t('languages.offline', {}, texts),
        close: t('panel.close', {}, texts),
      },
    };
    try {
      sessionStorage.setItem(LANGUAGE_UNDO, JSON.stringify(undo));
    } catch {
      // (kept a moment ago; without it, the language all the same)
    }
  }
  keepLanguage(code === browserLanguage() ? null : code);
  loadAgain();
}

// Light, dark or as the device has it: chosen in the settings, kept in the browser.
{
  const buttons = [...document.querySelectorAll('[data-theme-choice]')];
  const choose = (theme) => {
    state.theme = THEMES.includes(theme) ? theme : 'auto';
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.themeChoice === state.theme));
  };
  choose(loadSetting('theme', 'auto'));
  for (const button of buttons) {
    button.addEventListener('click', () => {
      choose(button.dataset.themeChoice);
      saveSetting('theme', state.theme);
      applyTheme();
      draw();
    });
  }
  applyTheme();
}

// How the vehicles show their delay (#220): as a number in a flag, coloured
// by kind (state.flags); as their colour, with its key in the card
// (state.colorBy); or not at all, for a calmer map. One setting, as together
// the two the page keeps give no more than these three; chosen in the
// settings, kept in the browser.
{
  const buttons = [...document.querySelectorAll('[data-delays-choice]')];
  const shown = () => (state.colorBy === 'delay' ? 'color' : state.flags ? 'number' : 'off');
  const show = () => {
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.delaysChoice === shown()));
    $('delay-legend').hidden = state.colorBy !== 'delay';
    // (the kinds' colours on no vehicle then: their chips without them, style.css)
    $('modes').classList.toggle('by-delay', state.colorBy === 'delay');
  };
  for (const button of buttons) {
    button.addEventListener('click', () => {
      const choice = button.dataset.delaysChoice;
      state.colorBy = choice === 'color' ? 'delay' : 'mode';
      // (coloured by delay the flags are left out whatever this says: kept for the way back)
      if (choice !== 'color') state.flags = choice === 'number';
      saveSetting('colorBy', state.colorBy);
      saveSetting('flags', state.flags);
      show();
      draw();
    });
  }
  show();
}

// Departure times as the time of day, as the minutes until they leave, or
// both: chosen in the settings, kept in the browser, for every list of
// departures (#81).
{
  const buttons = [...document.querySelectorAll('[data-times-choice]')];
  const choose = (times) => {
    state.times = TIMES.includes(times) ? times : 'both';
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.timesChoice === state.times));
  };
  choose(loadSetting('times', 'both'));
  for (const button of buttons) {
    button.addEventListener('click', () => {
      choose(button.dataset.timesChoice);
      saveSetting('times', state.times);
      showSelection();
    });
  }
}

// ---------- what connections are searched with (#457) ----------

// The kinds of transport, the minutes to change, the walking pace and the
// longest walk: a sheet as that for the time of a list. It opens from the
// settings, over them, and goes back to them; from the button beside the time
// of a list of connections; and from what the head of the list, or an arrival,
// says of it, with that row in view. A list is asked for again once it closes:
// a rider often sets more than one of them, and each is another search.
const travelDialog = $('travel');
const travelOpen = $('travel-open');
// (what a step by − or + has set, for a screen reader: they keep the focus, and say only what they do)
const travelSaid = $('travel-said');
let travelFrom = null; // what in the details opened it, by its data-focus

/**
 * Opens it.
 * @param from what in the details opens it, or null where the settings do
 * @param field what of it that is for: its row comes into view and gets the
 *   focus, by the keyboard or a mouse the field itself (a finger does not get
 *   the digit pad before it taps the field)
 */
function openTravel(from, event, field = null) {
  travelFrom = from;
  showRides();
  travelDialog.showModal();
  travelDialog.querySelector('.dialog-body').scrollTop = 0;
  if (!field) return;
  const row = field.closest('.setting');
  row.tabIndex = -1;
  row.scrollIntoView({ block: 'nearest' });
  (event.detail === 0 || event.pointerType === 'mouse' ? field : row).focus({ preventScroll: true });
}
travelOpen.addEventListener('click', (event) => openTravel(null, event));
closesByClick(travelDialog, $('travel-close'));
travelDialog.addEventListener('close', () => {
  // (a figure typed and not yet taken counts: the digit pad of an iPhone has no Enter)
  takeChange();
  travelSaid.textContent = '';
  $('travel-least').hidden = true;
  askNow();
  // (a screen reader hears the list now, where it has come: renderJourneys)
  if (ofJourney(state.selection) && state.selection.data && !state.selection.left) showSelection();
  if (!travelFrom && !settings.hidden) return travelOpen.focus({ preventScroll: true });
  // (what opened it, built anew meanwhile, or gone where all is as usual again: then the button that always does)
  if (!panel.hidden && !panel.contains(document.activeElement)) (panel.querySelector(`[data-focus="${travelFrom}"]`) ?? panelHead.querySelector('.tune') ?? panel).focus({ preventScroll: true });
});

// The kinds of transport a rider leaves out: a chip for each, as in the card.
const rideChips = new Map([...document.querySelectorAll('#travel-modes [data-mode]')].map((chip) => [chip.dataset.mode, chip]));
{
  const kept = loadSetting('without', []);
  if (Array.isArray(kept)) state.without = MODES.filter((kind) => kept.includes(kind));
}
/** The kinds the timetable has: the page came with a chip for each of them (server/lib/page.js). */
const ridesThere = () => state.kinds ?? MODES.filter((kind) => !rideChips.get(kind).hidden);
/** The kinds left out of a search: of those there are, and none where that would be all of them, as in another timetable. */
function leftOut() {
  const there = ridesThere();
  const out = there.filter((kind) => state.without.includes(kind));
  return out.length < there.length ? out : [];
}
function showRides() {
  const [there, out] = [ridesThere(), leftOut()];
  for (const [kind, chip] of rideChips) {
    chip.hidden = !there.includes(kind);
    chip.setAttribute('aria-pressed', String(!out.includes(kind)));
  }
  // (nothing to choose from with one kind alone)
  $('travel-modes').hidden = there.length < 2;
}
/** Leaves out these of the kinds the timetable has. Those left out that it does not have stay so for one that does. */
function setWithout(out) {
  const there = ridesThere();
  state.without = MODES.filter((kind) => (there.includes(kind) ? out : state.without).includes(kind));
  showRides();
  saveSetting('without', state.without);
  if (ofJourney(state.selection)) askAfresh();
}
for (const [kind, chip] of rideChips) {
  chip.addEventListener('click', () => {
    const [there, out] = [ridesThere(), leftOut()];
    // (one stays on: without any there is nothing to search with)
    const last = !out.includes(kind) && out.length === there.length - 1;
    $('travel-least').hidden = !last;
    travelSaid.textContent = last ? t('travel.least') : '';
    if (!last) setWithout(there.filter((other) => out.includes(other) !== (other === kind)));
  });
}
showRides();

// The minutes a rider wants at a stop to change (#428), from CHANGE_MIN to
// CHANGE_MAX, CHANGE_DEFAULT unless set: the departures of a stop opened from a
// trip start at its arrival and these. A spin button in the sheet above, kept
// in the browser: − and + count at once, Up and Down by one, Page Up and
// Page Down by five (stepChange); a figure typed in the digits of any script
// counts on Enter, when the field is left and when the sheet closes
// (readChange); anything else goes back to the figure before. A tap selects
// the figure, so that typing replaces it. The figure shows as the rows show
// figures, with the unit before or after it as the language writes it.
const changeField = $('change');
// (how long they, the walking pace or the longest walk rest before the list from the arrival is asked for with them)
const ASK_MS = 300;
let askTimer = null;
let askWaits = null; // what asks for it then, and for which details (`selection`): until it has, or something else is to
const changeLess = $('change-less');
const changeMore = $('change-more');
// (the unit read with the figure as its description too: some screen readers read the figure alone, not aria-valuetext)
const changeBefore = el('span', { class: 'unit', id: 'change-before', 'aria-hidden': 'true' });
const changeAfter = el('span', { class: 'unit', id: 'change-after', 'aria-hidden': 'true' });
changeField.before(changeBefore);
changeField.after(changeAfter);
changeField.setAttribute('aria-describedby', [changeBefore.id, changeAfter.id, 'change-hint'].join(' '));
function showChange() {
  const change = state.change;
  const figure = formatNumber(change);
  const text = withoutIsolates(t('departures.minutes', { count: change }));
  const at = text.indexOf(figure);
  changeBefore.textContent = at > 0 ? text.slice(0, at).trim() : '';
  changeAfter.textContent = at >= 0 ? text.slice(at + figure.length).trim() : '';
  changeField.value = figure;
  changeField.setAttribute('aria-valuenow', String(change));
  changeField.setAttribute('aria-valuetext', t('change.said', { count: change }));
  changeLess.setAttribute('aria-disabled', String(change <= CHANGE_MIN));
  changeMore.setAttribute('aria-disabled', String(change >= CHANGE_MAX));
}
function setChange(change) {
  const changed = change !== state.change;
  state.change = change;
  showChange();
  if (!changed) return;
  saveSetting('change', change);
  if (state.selection?.arrival || ofJourney(state.selection)) askAfresh();
}
/**
 * Asks for the open list of a stop with the stops close by, or of the
 * connections from it (#430), again, once the minutes to change, the walking
 * pace, the longest walk or the kinds of transport left out are set anew: one
 * from an arrival starts afresh, from the arrival and these, not from the start
 * it had. A screen reader hears the connections that come then (renderJourneys).
 */
function askAfresh() {
  const selection = state.selection;
  if (selection.left) return;
  // (and an answer still on its way, asked with those before, is not shown, nor its start kept: a new question from now,
  // see loadSelection; nor the departures after those listed, see keepLater)
  selection.turn = (selection.turn ?? 0) + 1;
  delete selection.laterAt;
  delete selection.busy;
  if (selection.type === 'journeys') {
    selection.unheard = true;
    // (also where the first of them stays the same: see say)
    say(lostSince() ?? '');
  }
  // (at another pace, or with another longest walk, other stops are close by, and the lines to choose from with them)
  if (selection.arrival || selection.near) selection.directionsAnew = true;
  if (selection.arrival) {
    delete selection.arrival.since;
    if (selection.data && here() === selection.data.path) history.replaceState({ ...withoutArrival(history.state), ...arrivalStep(selection) }, '', location.href);
  }
  // (connections still on their way for the first time: their head alone, with what they are asked for with now)
  if (selection.data) showSelection();
  else showHeadOf(selection);
  // (asked once the steps pause: Up held from 1 to 60 is one question, not 59; and what connections are searched with once its sheet closes, see also loadSelection)
  clearTimeout(askTimer);
  const ask = () => {
    askWaits = null;
    if (state.selection === selection && (selection.arrival || selection.near || ofJourney(selection)) && !selection.left) loadSelection();
  };
  askWaits = Object.assign(ask, { selection });
  if (!travelDialog.open) askTimer = setTimeout(ask, ASK_MS);
}
/** Asks at once what waits for the next change of a setting (askAfresh), where none is to come. */
function askNow() {
  clearTimeout(askTimer);
  askWaits?.();
}
/** Takes the figure typed into the field, or puts back the one before where it is none. */
function takeChange() {
  setChange(readChange(changeField.value) ?? state.change);
}
changeField.addEventListener('change', takeChange);
changeField.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    takeChange();
    changeField.select();
    return;
  }
  const change = stepChange(readChange(changeField.value) ?? state.change, event.key);
  if (change === null) return;
  event.preventDefault();
  setChange(change);
  changeField.select();
});
{
  // (selected as it gets the focus, and kept so by the release of the press that gave it: else that puts the caret at it)
  let focused = false;
  changeField.addEventListener('focus', () => {
    focused = true;
    changeField.select();
  });
  changeField.addEventListener('mouseup', (event) => {
    if (focused) event.preventDefault();
    focused = false;
  });
}
for (const [button, step] of [[changeLess, -1], [changeMore, 1]]) {
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-disabled') === 'true') return;
    setChange(Math.min(CHANGE_MAX, Math.max(CHANGE_MIN, state.change + step)));
    travelSaid.textContent = t('change.said', { count: state.change });
  });
}
showChange();

// The pace a rider walks at from stop to stop (#430): five steps by name,
// each no more than slower or faster than the usual one, with its speed and
// the time it takes for 1 km beneath. A spin button in the sheet, kept in
// the browser: − and +, Up and Down go a step, Home and End to the slowest and
// the fastest (stepPace).
const paceField = $('pace');
const paceLess = $('pace-less');
const paceMore = $('pace-more');
function showPace() {
  const names = [...paceField.children];
  const step = PACES.indexOf(state.pace);
  names.forEach((name, k) => name.toggleAttribute('data-current', k === step));
  paceField.setAttribute('aria-valuenow', String(state.pace));
  paceField.setAttribute('aria-valuetext', t('pace.said', { step: names[step].textContent, kmh: state.pace }));
  $('pace-speed').textContent = t('pace.speed', { kmh: state.pace, count: kmMinutes(state.pace) });
  paceLess.setAttribute('aria-disabled', String(step === 0));
  paceMore.setAttribute('aria-disabled', String(step === PACES.length - 1));
  showWalkReach();
}
function setPace(pace) {
  if (pace === state.pace) return;
  state.pace = pace;
  showPace();
  saveSetting('pace', pace);
  if (state.selection?.arrival || state.selection?.near || ofJourney(state.selection)) askAfresh();
}
paceField.addEventListener('keydown', (event) => {
  const pace = stepPace(state.pace, event.key);
  if (pace === null) return;
  event.preventDefault();
  setPace(pace);
});
for (const [button, key] of [[paceLess, 'ArrowDown'], [paceMore, 'ArrowUp']]) {
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-disabled') === 'true') return;
    setPace(stepPace(state.pace, key));
    travelSaid.textContent = paceField.getAttribute('aria-valuetext');
  });
}
showPace();

// The longest walk a rider wants (#449), to the first stop, to change and to
// the destination: one of five, in minutes, kept in the browser. How far
// that is at their pace stands beneath, to 10 m and never more than it is.
function showWalkReach() {
  $('longest-reach').textContent = t('longest.reach', { count: state.walk, metres: Math.floor(reachOf(state.walk, state.pace) / 10) * 10 });
}
{
  const buttons = [...document.querySelectorAll('[data-walk-choice]')];
  const show = () => {
    for (const button of buttons) button.setAttribute('aria-pressed', String(Number(button.dataset.walkChoice) === state.walk));
    showWalkReach();
  };
  for (const button of buttons) {
    const walk = Number(button.dataset.walkChoice);
    button.textContent = formatNumber(walk);
    button.setAttribute('aria-label', t('change.said', { count: walk }));
    button.addEventListener('click', () => {
      if (walk === state.walk) return;
      state.walk = walk;
      show();
      travelSaid.textContent = $('longest-reach').textContent;
      saveSetting('walk', walk);
      if (state.selection?.arrival || state.selection?.near || ofJourney(state.selection)) askAfresh();
    });
  }
  show();
}

// The clock on the board of a stop, or none for a board on a screen that
// has a clock of its own: chosen in the settings, kept in the browser.
{
  const buttons = [...document.querySelectorAll('[data-clock-choice]')];
  const show = () => {
    for (const button of buttons) button.setAttribute('aria-pressed', String((button.dataset.clockChoice === 'on') === state.clock));
  };
  for (const button of buttons) {
    button.addEventListener('click', () => {
      state.clock = button.dataset.clockChoice === 'on';
      saveSetting('clock', state.clock);
      show();
      showSelection();
    });
  }
  show();
}

// ---------- detail panel ----------

const panel = $('panel');
// What the details are of stays at the top; what is listed scrolls below it.
const panelHead = $('panel-head');
const panelBody = $('panel-body');
// The details themselves never scroll, only what is listed in them (style.css: overflow hidden, which a script, the
// focus or the browser's search can scroll all the same): their head with the way back and its buttons stays in sight.
panel.addEventListener('scroll', () => { if (panel.scrollTop) panel.scrollTop = 0; }, { passive: true });
let panelTimer = null;
// (how many tries in a row the open details' answer has not come: see retryIn)
let detailTries = 0;
// (what had the keyboard focus when the details opened: see closePanel)
let panelOpener = null;

// The header card folds (data-fold, style.css) to its title row: it has two
// heights, that and all of it. Its grip, a row at its foot, folds and
// unfolds it, with a tap or a pull. On a phone it folds by itself while the
// details of a stop, a line or a trip are open, so that the map has the room
// between it and them, and held sideways, where they stand beside it, the
// map's buttons the room below it (#424); unfolded there, it folds again when
// the map is touched. The details never lie under it: a sheet comes up to its
// foot at most, and moves with that foot as it unfolds and folds (sheetGap,
// "the card's foot").
const card = { folded: false, unfolded: false }; // folded by the visitor; unfolded while details are open on a phone
let sheetOwn = null; // (the height of the sheet before the card's foot moved it down, to go back to: see followCard)
let sheetOwnNatural = false; // (whether that was the height it has by itself)
let sheetNatural = null; // (the height in px a sheet glides to on its way back to as high as it is by itself: restNatural)
let sheetRaised = null; // (the height a sheet was given for a list to be seen to its end, as its style has it: showEnd)
let sheetAtTop = false; // whether the sheet last came to rest at the highest of its heights, up to the card
let cardFoldedAt = -Infinity; // (when a touch on the map folded the card last)
const sheetOpen = () => narrowScreen.matches && !panel.hidden;
/** Whether open details have the card fold by itself: on a phone, upright and held sideways; not on a display, whose card has no grip. */
const cardGivesWay = () => !panel.hidden && !state.display && (narrowScreen.matches || lowScreen.matches);
function showFold() {
  const fold = cardGivesWay() ? !card.unfolded : card.folded;
  if (fold) document.documentElement.dataset.fold = '';
  else delete document.documentElement.dataset.fold;
  $('card-grip').setAttribute('aria-expanded', String(!fold));
}
function setFold(fold) {
  if (cardGivesWay()) card.unfolded = !fold;
  else card.folded = fold;
  showFold();
}
// (also as the page comes: at the address of a stop or a line its details are open from the start)
new MutationObserver(() => {
  if (panel.hidden) {
    card.unfolded = false;
    sheetOwn = null;
  }
  showFold();
  // (with the card as it is now: where the map follows the visitor, they go to their new place at once)
  centreAfresh();
  renderBanner();
  markLost(panel.hidden ? false : document.documentElement.hasAttribute('data-lost') || Boolean(state.selection?.failing));
}).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
for (const screen of [narrowScreen, lowScreen]) {
  screen.addEventListener('change', () => {
    showFold();
    // (a search that is typed in stays open in the folded card: the keyboard of a tablet may be what makes the window low)
    if (document.documentElement.dataset.fold !== undefined && searchBox.contains(document.activeElement)) $('controls').classList.add('searching');
  });
}
showFold();
// The grip works as that of the details: a tap takes the card to its other
// height, gliding; pulled, the card's foot follows the finger, and let go it
// comes to rest folded or unfolded, the nearer or the one it was flicked to.
const controls = $('controls');
const grip = $('card-grip');
const folded = () => document.documentElement.dataset.fold !== undefined;
// The grip's strip below the card (style.css), a finger's worth, reaches into
// the map and stops short of the details: on a phone the sheet comes up to
// just below the card, and its own bar is then where the strip would be.
const GRIP_REACH_PX = 31; // (as high as the strip is in style.css: with the row and the 2 px above it, 44 px)
// (where the grip is a row with a chevron, under a mouse, it has no strip: style.css)
const gripRow = matchMedia('(hover: hover) and (pointer: fine)');
// Folded, with the details come up right below it, the strip has no map to
// lie on: the pill's column reaches up over the title as far as the strip
// falls short, clear of the lens and the gear and their room for a finger
// (style.css, the round buttons of the title row), and not over a search
// opened in that row or the settings box (style.css).
const reachUp = document.createElement('span');
reachUp.className = 'reach-up';
grip.append(reachUp);
function gripReachUp(reach, gripBox) {
  if (!folded() || !gripBox || reach >= GRIP_REACH_PX) {
    grip.style.setProperty('--up', '0px');
    return;
  }
  const middle = gripBox.left + gripBox.width / 2;
  let [left, right] = [middle - 80, middle + 80];
  for (const button of controls.querySelectorAll('.title > button')) {
    if (!button.getClientRects().length) continue;
    const { left: from, right: to } = button.getBoundingClientRect();
    // (with their room for a finger, 7 px to each side, and 1 px between)
    if (from - 8 < right && to + 8 > left) {
      if (from > middle) right = Math.min(right, from - 8);
      else left = Math.max(left, to + 8);
    }
  }
  // (a column as wide on both sides of the pill, which stays its middle)
  const half = Math.max(0, Math.min(middle - left, right - middle));
  grip.style.setProperty('--up-left', `${Math.round(middle - half - gripBox.left)}px`);
  grip.style.setProperty('--up-width', `${Math.round(2 * half)}px`);
  grip.style.setProperty('--up', `${GRIP_REACH_PX + 2 - reach}px`);
}
function gripReach() {
  // (what is where, first: then what follows from it)
  const gripBox = grip.getClientRects().length ? grip.getBoundingClientRect() : null;
  const room = sheetOpen() ? panel.getBoundingClientRect().top - (gripBox?.bottom ?? 0) - 4 : Infinity;
  const about = $('about-open');
  const box = about.getBoundingClientRect();
  // (from the head of the block, whose first line is the count's: not a control, so the finger may reach over it)
  const line = $('about-block').getBoundingClientRect();
  const card = controls.getBoundingClientRect();
  const links = $('links').hidden ? null : $('links').getBoundingClientRect();
  const reach = Math.max(0, Math.min(GRIP_REACH_PX, Math.floor(room)));
  grip.style.setProperty('--reach', `${reach}px`);
  gripReachUp(reach, gripBox);
  // The way to "how it works" takes a finger in its own column (style.css,
  // "room for a finger"): from the chips' room above its line down to the
  // grip, past the operator's links where it has not 44 px above them (their
  // own boxes keep theirs), and on the grip's row beside its pill, which is
  // the grip's: as far as the foot of the card on the side with more room.
  const top = line.top - ABOUT_ABOVE_PX;
  let floor = gripBox ? gripBox.top - 2 : card.bottom;
  if (links && links.top - 2 - top >= 44) floor = Math.min(floor, links.top - 2);
  about.style.setProperty('--up', `${Math.max(0, Math.round(box.top - line.top))}px`);
  about.style.setProperty('--foot', `${Math.max(0, Math.floor(floor - box.bottom))}px`);
  // (where the pill's column cuts through the link's, the side with more room reaches 44 px past the pill, so that
  // there is a finger's width there all the way down: over the line's plain text, the empty card, or between the
  // operator's links)
  let row = null;
  let wide = [box.left - 6, box.right + 6];
  if (gripBox && floor === gripBox.top - 2 && card.bottom > floor) {
    const middle = gripBox.left + gripBox.width / 2;
    const [left, right] = wide;
    const [pillLeft, pillRight] = [middle - 22, middle + 22];
    if (pillLeft - left > right - pillRight) {
      const from = Math.min(left, Math.max(card.left + 8, pillLeft - 44));
      row = [from, Math.min(right, pillLeft)];
      wide = [from, right];
    } else {
      const to = Math.max(right, Math.min(card.right - 8, pillRight + 44));
      row = [Math.max(left, pillRight), to];
      wide = [left, to];
    }
  }
  about.style.setProperty('--wide-left', `${Math.round(wide[0] - box.left)}px`);
  about.style.setProperty('--wide-right', `${Math.round(box.right - wide[1])}px`);
  about.style.setProperty('--row-left', `${row ? Math.round(row[0] - box.left) : 0}px`);
  about.style.setProperty('--row-width', `${row ? Math.max(0, Math.round(row[1] - row[0])) : 0}px`);
  about.style.setProperty('--row-height', `${row ? Math.max(0, Math.floor(card.bottom - floor)) : 0}px`);
}
// (how far above its line the way to "how it works" takes a finger: the room style.css leaves above that line)
const ABOUT_ABOVE_PX = 11.5;
// (where the pointer changes, as on a laptop that is also touched: the rows of a line or a trip as high as it needs)
touchScreen.addEventListener('change', () => ['line', 'trip'].includes(state.selection?.type) && state.selection.data && showSelection());
const reaching = new ResizeObserver(gripReach);
reaching.observe(panel);
reaching.observe(controls);
narrowScreen.addEventListener('change', gripReach);
let cardHigh = 0; // (the card's height unfolded, as measured last)
/** The card's height folded and unfolded, in px, as it is by itself: measured with the other state put on for a moment. */
function cardHeights() {
  const was = folded();
  const given = controls.classList.contains('sized') ? controls.style.height : null;
  controls.classList.remove('sized');
  controls.style.height = '';
  setFoldAttribute(true);
  const low = controls.offsetHeight;
  setFoldAttribute(false);
  const high = controls.offsetHeight;
  cardHigh = high;
  setFoldAttribute(was);
  if (given !== null) {
    controls.classList.add('sized');
    controls.style.height = given;
  }
  return [low, high];
}
function setFoldAttribute(fold) {
  if (fold) document.documentElement.dataset.fold = '';
  else delete document.documentElement.dataset.fold;
}
/** Gives the card a height of its own, all of it shown and what does not fit cut off; null takes that away. */
function sizeCard(height) {
  if (height === null) {
    controls.classList.remove('sized');
    controls.style.height = '';
    return;
  }
  controls.classList.add('sized');
  controls.style.height = `${Math.round(height)}px`;
}
let cardRest = null; // (the end of a glide under way)
/** Glides the card from the height it has to folded or unfolded, then leaves it as it is by itself. */
function restCard(fold) {
  clearTimeout(cardRest);
  const [low, high] = cardHeights();
  if (!controls.classList.contains('sized')) sizeCard(folded() ? low : high);
  setFoldAttribute(false);
  void controls.offsetHeight;
  sizeCard(fold ? low : high);
  // (the details up to its foot glide with it, to where that foot comes to rest)
  followCard(controls.getBoundingClientRect().top + (fold ? low : high), sheetGap(!fold), false);
  // (where the details closed or opened while it glided, the card is as it is with or without them, not as it was told)
  const open = cardGivesWay();
  const done = () => {
    sizeCard(null);
    if (cardGivesWay() === open) setFold(fold);
    else showFold();
    // (at rest: see sideways)
    clearMapButtons();
    placeBubbles();
  };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) done();
  else cardRest = setTimeout(done, 220);
}
grip.addEventListener('click', () => restCard(!folded()));
{
  let drag = null; // as for the details: where it began, the height then, and whether it has moved enough to be a pull
  grip.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    grip.classList.add('grabbed');
    drag = { id: event.pointerId, y: event.clientY, height: controls.offsetHeight, moved: false, last: [[event.timeStamp, event.clientY]] };
  });
  grip.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const by = event.clientY - drag.y;
    if (!drag.moved) {
      if (Math.abs(by) < SHEET_DRAG_PX) return;
      drag.moved = true;
      clearTimeout(cardRest);
      grip.setPointerCapture(drag.id);
      drag.heights = cardHeights();
      controls.classList.add('dragging');
      sizeCard(drag.height);
      setFoldAttribute(false);
    }
    const [low, high] = drag.heights;
    const height = Math.max(low - 12, Math.min(high + 12, drag.height + by));
    sizeCard(height);
    // (the details below follow its foot at once, as far below it as they come to be folded or unfolded, in between in
    // proportion)
    const part = Math.max(0, Math.min(1, (height - low) / Math.max(1, high - low)));
    followCard(controls.getBoundingClientRect().top + height, sheetGap(false) + part * (sheetGap(true) - sheetGap(false)), true);
    drag.last.push([event.timeStamp, event.clientY]);
    if (drag.last.length > 5) drag.last.shift();
  });
  const end = (event) => {
    grip.classList.remove('grabbed');
    if (!drag || event.pointerId !== drag.id) return;
    const { moved, last, heights: [low, high] = [] } = drag;
    drag = null;
    if (!moved) return;
    controls.classList.remove('dragging');
    panel.classList.remove('following');
    // (a pull ends without the click a tap ends in)
    const swallow = (click) => {
      click.stopPropagation();
      click.preventDefault();
    };
    grip.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => grip.removeEventListener('click', swallow, { capture: true }), 300);
    const [[t0, y0]] = last;
    const [t1, y1] = last.at(-1);
    const speed = t1 > t0 ? (y1 - y0) / (t1 - t0) : 0; // px per ms, downwards
    const now = controls.offsetHeight;
    const fold = event.type === 'pointercancel' ? now < (low + high) / 2 : speed > SHEET_FLICK ? false : speed < -SHEET_FLICK ? true : now < (low + high) / 2;
    restCard(fold);
  };
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
}
// (a touch on the map folds the card and is not a tap on the map as well: as outside an open box. Not one on the
// details: they would move up with the card's foot under the finger, and what it meant to tap with them.)
// (one that takes the press: not "+" where the map goes no nearer)
const ofMapButton = (event) => event.target.closest('.maplibregl-ctrl :is(button:enabled, summary, a)') !== null;
$('map').addEventListener('pointerdown', (event) => {
  // (not a press on one of the map's buttons, see below)
  if (!cardGivesWay() || !card.unfolded || ofMapButton(event)) return;
  // (gliding, as from its grip: the details up to its foot go with it)
  restCard(true);
  cardFoldedAt = performance.now();
  // The click that ends this touch does not land on the details: they glide
  // up under the finger meanwhile, and would take it (a row, their ✕).
  const swallow = (click) => {
    stop();
    // (a click of no finger, as a key or a screen reader makes, is one of its own)
    if (click.detail === 0 || !panel.contains(click.target)) return;
    click.stopPropagation();
    click.preventDefault();
  };
  const stop = () => {
    document.removeEventListener('click', swallow, true);
    removeEventListener('pointerdown', stop, true);
    removeEventListener('keydown', stop, true);
  };
  document.addEventListener('click', swallow, true);
  // (until that click; a touch that moved has none, and then until the next touch or key, which are their own)
  addEventListener('pointerdown', stop, true);
  addEventListener('keydown', stop, true);
});
// (one on a button of the map folds it above a sheet only once the button has had it, which may move with the card and
// slip away from under the finger; not for the keyboard, which stays on the button. Held sideways the card stays: the
// buttons have their room beside each other there, and the one for the visitor's position is pressed twice.)
$('map').addEventListener('click', (event) => {
  if (event.detail === 0 || !sheetOpen() || !card.unfolded || !ofMapButton(event)) return;
  restCard(true);
  // (the second tap of two, where the button has moved away, is none on the map)
  cardFoldedAt = performance.now();
});

function closePanel() {
  if (afterStepBack(closePanel)) return;
  if (state.adding) closeSearch();
  // (where one asks where to go, that goes with them: Back brings both again, see "where to?")
  hideQuestion(true);
  state.moves = (state.moves ?? 0) + 1;
  // (what Enter on the map opened goes under the crosshair again only as those very details close: see "the crosshair")
  if (!openedByCross(state.selection)) cross.opened = null;
  state.addressPending = false;
  // (the step that stood for failed details opened from the map alone: gone with them, as their own step would be)
  if (stepHeld && !here()) {
    stepHeld = false;
    history.back();
  }
  $('panel-said').textContent = '';
  // (asked before a board that closes builds the details anew: see below)
  const keyboard = panel.contains(document.activeElement) && document.activeElement.matches(':focus-visible');
  focusBack = null;
  // (a board closes with its details; its address stays as it was, the step back to it)
  if (state.board !== null) setBoard(null, false);
  const picked = pickedQuery();
  state.selection = null;
  sight = null;
  state.extra = [];
  state.lines = [];
  if (choiceDialog.open) choiceDialog.close();
  closeLeave();
  shareable(false);
  showAddress('', null);
  holdLast('');
  pickedChanged(picked);
  clearTimeout(panelTimer);
  hideSaid();
  panel.hidden = true;
  mainHeading();
  // The keyboard focus goes back to what opened the details, or else to the
  // search, and not to the start of the page (#194). After a click or a tap
  // it is left where it falls: moved, it would show a ring.
  if (keyboard) {
    // (as the card is now the details are closed, not as it was folded over them: the search where it is to be seen)
    card.unfolded = false;
    showFold();
    focusGivenBack = true;
    panelOpener?.focus({ preventScroll: true });
    if (document.activeElement !== panelOpener) (searchBehindLens() ? $('search-open') : searchField).focus({ preventScroll: true });
    focusGivenBack = false;
  }
  panelOpener = null;
  // (what Enter on the map opened: under the crosshair again as the keyboard came back, see "the crosshair", or not at all)
  cross.opened = null;
  // (opened again, the sheet is as high as it is by itself)
  setSheetHeight(null);
  draw();
}
$('panel-close').addEventListener('click', closePanel);
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  // Escape closes what is on top: a dialog lies over all else and closes by itself, then the settings, then the details.
  if (aboutDialog.open || notesDialog.open || choiceDialog.open || leaveDialog.open || travelDialog.open || languagesDialog.open) return;
  if (!settings.hidden) {
    const fromDetails = settingsFrom && panel.querySelector(settingsFrom);
    showSettings(false);
    if (!fromDetails) settingsButton.focus();
  } else if (state.asking) {
    cancelQuestion(true);
  } else if (state.selection) {
    // (details opened from others: back to those, as their way back goes, see showWayBack; else closed)
    const back = panelHead.querySelector('.panel-back');
    if (back) back.click();
    else closePanel();
  } else if (state.display && !FIXED) {
    leaveDisplay();
  } else if (!panel.hidden) {
    closePanel();
  }
});

// ---------- addresses (#37) ----------

// What is open, a stop or a line, has its address in the address bar of the
// browser, to be passed on, kept and found by a search: back closes it
// again, a reload keeps it. A trip has none. Addresses are from where the
// instance is, which first.js has made the base of the page.

/** The address the page is at, from where the instance is: 'stop/…', 'line/…', or '' for the map alone. */
const here = () => decodeURIComponent(location.pathname).slice(new URL(document.baseURI).pathname.length);
// The title of the page with nothing open, and the name of the instance (loadArea); until then as the server wrote it into
// the page, for the details opened with the answer it was sent with (takeSent), also where api/area does not answer.
let pageTitle = document.title;
let siteName = document.querySelector('meta[property="og:site_name"]')?.content || APP_NAME;

/** The title of the page of a stop, with its town where the name does not say it (#254), as the server gives its page (stopTitle in server/lib/addresses.js). */
function stopTitle(name, town = null) {
  const shown = townToShow(name, town);
  return `${t('address.stopTitle', { stop: shown ? t('address.stopWithTown', { stop: name, town: shown }) : name })} – ${siteName}`;
}

/** A line as a rider says it, "Tram 10", "U1" (lineSaid in panel.js). */
function lineSaid(name, mode) {
  return lineSaidOf(name, mode, { t });
}

function lineTitle({ name, mode }) {
  const line = lineSaid(name, mode);
  const words = t('address.lineTitle', { line, route: '' }).replace(/\s+/g, ' ').trim();
  return `${words.charAt(0).toLocaleUpperCase(language)}${words.slice(1)} – ${siteName}`;
}

/** The title of the page with these details open, from what the server said of them last. */
const detailsTitle = ({ type, data }) => (type === 'journeys' ? journeysTitle(data) : type === 'connection' ? connectionTitle(data) : type === 'trip' ? tripTitle(data) : type === 'line' ? lineTitle(data) : stopTitle(data.name, data.town));

/** The title of the page of the connections between two stops (#430), as the server writes it (journeysWords in server/lib/addresses.js). */
function journeysTitle({ from, to }) {
  const said = ({ name, town }) => {
    const shown = townToShow(name, town);
    return shown ? t('address.stopWithTown', { stop: name, town: shown }) : name;
  };
  return `${t('address.journeysTitle', { from: said(from), to: said(to) })} – ${siteName}`;
}

/** The title of the page of one of them, open (panel.js). */
const connectionTitle = (data) => `${connectionTitleOf(data, drawing())} – ${siteName}`;

/** The title of the page of a trip (#178), as the server writes it (tripWords in server/lib/addresses.js). */
function tripTitle({ line: name, mode, to }) {
  const line = lineSaid(name, mode);
  const words = t('address.tripTitle', { line, to });
  return `${words.charAt(0).toLocaleUpperCase(language)}${words.slice(1)} – ${siteName}`;
}

// (the address the page was sent for: the title the server gave it says more than this script knows, a line's ends, and is kept while the page is there;
// not where it is in another language than the one chosen here, which the server knows nothing of)
let servedAt = sentInAnother() || KEPT ? null : here();

/**
 * An address of a stop by its name and its place (stopPathAt), from what an
 * answer or the search says of it: one the server finds it by, where the page
 * has not had its own address from the server (that of an answer, `path`,
 * #288), and the same for the same stop, to tell stops apart by. The server
 * keeps the places of its stops to 1e-5 degrees (timetable.js); api/departures
 * answers the place as the timetable has it, which the fourth decimal may
 * round the other way.
 */
const stopPathOf = ({ name, lat, lon }) => stopPathAt(name, Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5);

/**
 * Puts the address of what is open into the address bar, as a new step back,
 * and gives the page its title.
 * @param from the name of the details this was opened from (sheetName), kept
 *   with the step for the way back to them (see "the way back")
 * @param more what else the step keeps: of a list from a trip's arrival, that (arrivalStep)
 */
function showAddress(path, title, from = null, fromStop = null, more = {}) {
  if (path !== servedAt) {
    document.title = withPlainMarks(title ?? pageTitle);
    servedAt = null;
  }
  // (the step held for them is the one they are at)
  // (the list of the connections kept is at that of the map: closed, the map has a step of its own)
  if (path === here() && !(history.state?.saved && state.areaShown)) {
    stepHeld = false;
    return;
  }
  // (in place of the step that stood for them while they did not load: see "a connection lost")
  const step = stepHeld ? 'replaceState' : 'pushState';
  stepHeld = false;
  // (the settings of the page in its address stay; a board, with its further stops, only where one is shown)
  history[step](from || Object.keys(more).length ? { ...(from ? { from } : {}), ...(fromStop ? { fromStop } : {}), ...more } : null, '', new URL(`${path}${boardQuery(location.search, state.board, state.extra, state.lines, whenIn(state.selection))}`, document.baseURI));
}

/**
 * Opens what the address of the page names (api/address): the stop, with
 * the map on it, or the line. Where it names nothing, the page says so and
 * looks for the name in it with the search. False while the server has no
 * timetable to look in: asked again with its next answer.
 * @param loaded whether the page was loaded at the address: then the server
 *   has counted it as a visit of it already (#158)
 */
async function openAddress(loaded = false) {
  const path = here();
  if (!path) {
    if (loaded && savedStep() && !state.selection) openSaved(true);
    return true;
  }
  // (what the visitor does meanwhile, as opening other details, wins over an answer that comes after it: see "a connection lost")
  const moves = state.moves;
  // (where the connection is known to be lost, what the page holds of the address at once, not after a question that hangs)
  const held = heldAt(path);
  // (and connections at once in any case, which take the server a moment to search for: what they were, while they are
  // asked for anew, #430; and one of them, open, which the list had at once as well; not one that has run: whether it is
  // still the one it was, or the list from now has its place, the server says)
  if (held && (connectionLost() || state.selection?.failing || (ofJourney(held.selection) && stillAhead(held)))) {
    restoreHeld(held, path);
    return true;
  }
  // (an answer that takes long: the details of the address left are not shown under this one meanwhile)
  const slow = setTimeout(() => {
    if (!loaded && here() === path && state.moves === moves && !panel.hidden && state.selection?.path !== path) showLoadingOf(path);
  }, SLOW_MS);
  let res;
  try {
    res = await askServer(`api/address?path=${encodeURIComponent(path)}`);
  } catch {
    clearTimeout(slow);
    // (an answer that came too late for an address the page has left meanwhile: not for the one it is at now)
    return here() === path && state.moves === moves ? addressLost(path, loaded) : true;
  }
  if (here() !== path || state.moves !== moves) return true;
  clearTimeout(slow);
  state.addressPending = false;
  // (at the start the page asks again by itself; else as an answer that did not come)
  if (res.status === 503) return loaded ? false : addressLost(path, loaded);
  if (!res.ok) {
    // (a board of several stops goes on with the others: see "a board of several stops")
    if (await openNextStop(path)) return true;
    // (of two stops which is not there, #430)
    const { gone } = await res.json().catch(() => ({}));
    if (here() === path && state.moves === moves) addressGone(path, gone);
    return true;
  }
  let found;
  try {
    found = await res.json();
  } catch {
    return here() === path && state.moves === moves ? addressLost(path, loaded) : true;
  }
  if (here() !== path || state.moves !== moves) return true;
  openFound(found, path, loaded);
  return true;
}

/**
 * Opens what an address names, as api/address has said (openAddress), or as
 * the page was sent with it (takeSent).
 * @param answer the first answer of its details, as the server wrote it into
 *   the page (#333): taken as it is, and the map put on them once it is there
 *   (placeSent); null to ask for it
 */
function openFound(found, path, loaded, answer = null) {
  // (a display whose address names a section of the map keeps it: it was set up so. On a wall also where the address is opened
  // anew, as after a new timetable: nobody has moved the map there)
  const mapStays = state.viewAsked && (loaded || FIXED);
  // (a stop that has moved a little, or has another name: the address it has now; that of a line or a trip without a board, which only a stop and the connections to one have)
  const search = queryOf(found.type, location.search);
  if (found.path !== path || search !== location.search) history.replaceState(history.state, '', new URL(`${found.path}${search}`, document.baseURI));
  const sent = answer ? { answer } : {};
  if (found.type === 'line') {
    selectLine(found, { counted: loaded, addressed: true, from: history.state?.from, fromStop: history.state?.fromStop, ...sent });
    return;
  }
  // (a trip, #178: the map is brought to it once it is there, see renderTrip, unless a display's address says where the map is)
  if (found.type === 'trip') {
    // (open already, and not left by Back: as it is, its question on its way)
    if (state.selection?.type === 'trip' && state.selection.id === found.id && !state.selection.left) return;
    const heldTrip = visited.get(found.path)?.selection?.data;
    select('trip', found.id, { counted: loaded, addressed: true, ...(heldTrip ? { hint: { line: heldTrip.line, mode: heldTrip.mode, to: heldTrip.to } } : {}), fit: !answer && !mapStays, from: history.state?.from, fromStop: history.state?.fromStop, ...sent });
    return;
  }
  // (the connections between two stops, #430: where the page is opened at them, and beside a board, the map on both ends at once, until
  // their ways are there, fitList; unless the address of a display says where the map is)
  if (found.type === 'journeys') {
    const board = readBoard(location.search);
    const when = whenOf(whenAsked(), now());
    if (board !== state.board) setBoard(board);
    select('journeys', null, { start: found.from, goal: found.to, when, mine: history.state?.mine, ran: found.ran, counted: loaded, addressed: true, fit: !mapStays, kept: mapStays, from: history.state?.from });
    if ((loaded || board !== null) && !mapStays) showBoardPlaces([found.from, found.to]);
    return;
  }
  // (one of them, as it is now: the map on all of it once it is there, see fitConnection)
  if (found.type === 'connection') {
    if (state.selection?.type === 'connection' && state.selection.id === found.rides && !state.selection.left) return;
    select('connection', found.rides, { start: found.from, goal: found.to, mine: history.state?.mine, counted: loaded, addressed: true, fit: !mapStays, from: history.state?.from });
    return;
  }
  // (the board of the stop, where the address has one: a line has none; and its further stops, read before the board is written into the address again)
  const board = readBoard(location.search);
  const stops = readStops(location.search, found.path.slice('stop/'.length));
  state.extra = stops;
  // (and the lines it shows, where the address names them: read before the board writes the address anew)
  const asked = new URLSearchParams(location.search);
  const lines = asked.has('lines') ? readChoice(asked.get('lines')) : undefined;
  state.lines = lines ?? [];
  if (board !== state.board) setBoard(board);
  // (as from the search: on a narrow screen the details cover the lower half, so the stop goes above the middle; a board does not)
  if (!mapStays && (!answer || history.state?.arrival)) map.easeTo({ center: [found.lon, found.lat], zoom: Math.max(map.getZoom(), SEARCH_ZOOM), offset: board === null ? stopOffset() : [0, 0], duration: 0 });
  // (landing here, not on a board: the one tip may follow, once the departures are there)
  // (a list from a trip's arrival as the step has it, #428: asked for as such, not as the page was sent with the list from now)
  const step = arrivalStep(history.state ?? {});
  select('station', null, { at: found, counted: loaded, addressed: true, kept: mapStays, stops, tip: loaded && board === null, from: history.state?.from, view: history.state?.view, ...(lines ? { lines } : {}), ...step, ...(step.arrival ? {} : sent) });
}

/**
 * The first answer of the details at the address the page was sent for, as
 * the server wrote it into the page (#333, sentData in server/lib/page.js):
 * what api/address says of the address (found), what the details' first
 * question would get (answer), and the time zone their times are shown in.
 * Null where the page has none.
 */
function readSent() {
  const node = document.getElementById('sent-answer');
  if (!node) return null;
  node.remove();
  try {
    return JSON.parse(node.textContent);
  } catch {
    return null;
  }
}

/**
 * Opens the details of the page's address with the answer the page was sent
 * with (#333): they are open details from the start, as any others, also
 * where no answer of the server comes after the page, as on a train before a
 * tunnel – their way back, Back to them, their switches, their filter, and
 * what is shown while the connection is lost. Asked for anew at once; the
 * visit was counted with the page (#158). The map is put on them once the
 * server has said what it shows (placeSent).
 */
function takeSent() {
  const sent = readSent();
  if (!sent?.found || !sent.answer || sent.found.path !== here()) return;
  // (the times as the server wrote them: before api/area, which says it too; and whether its delays are current, as the map's
  // first answer would say, by which departures without a reported one have their question mark, see drawing)
  if (sent.timeZone) setTimeZone(sent.timeZone);
  if (state.realtimeAt === null && sent.realtime !== undefined) state.realtimeAt = sent.realtime;
  // (the further stops of a board, as loadBoardStop would have them: the board comes whole, also without a connection)
  for (const stop of sent.further ?? []) {
    boardStopData.set(stop.path, stop.found && stop.answer ? { name: stop.found.name, lat: stop.found.lat, lon: stop.found.lon, departures: stop.answer, gone: false } : { gone: true, askedAt: Date.now() });
  }
  openFound(sent.found, here(), true, sent.answer);
  // (opened: not again with the first answer of the map, which puts the map on them, see poll)
  state.addressOpened = true;
  state.sentOpened = true;
}

/**
 * Puts the map, now that it is there, on the details the page was sent with
 * (takeSent), as openAddress puts it on what it opens: a stop above the
 * sheet, the stops of a board, a line where it runs, a trip where it is, all
 * of a connection.
 */
function placeSent(selection) {
  selection.unplaced = false;
  // (a display whose address names a section of the map keeps that section: it was set up so)
  selection.kept = state.viewAsked;
  if (selection.type === 'station') {
    if (selection.kept) return;
    // (by the place it was asked for, else by its answer's: a stop opened from the map or a row of a trip has no other)
    const { lat, lon } = selection.at ?? selection.data ?? {};
    if (lat === undefined) return;
    map.easeTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), SEARCH_ZOOM), offset: state.board === null ? stopOffset() : [0, 0], duration: 0 });
    if (state.board === null || !selection.data) return;
    showBoardStops(selection.data);
    // (and its further stops, which come with the next answer: in view with it)
    if (state.extra.some((stop) => !boardStopData.has(stop.path))) selection.fitOnAnswer = true;
  } else if (selection.type === 'line') {
    // (where it runs, once that has come: it is not in the page, see sentData)
    if (selection.route) fitLine(selection.data);
    else selection.fitOnAnswer = true;
  } else if (!selection.kept) {
    selection.fit = true;
    if (selection.type === 'connection') fitConnection(selection.data);
    else fitTrip({ ...selection.data, now: now() });
  }
}

/**
 * Opens a favourite stop that was tapped where the map has no station of it
 * (#245), by its address: that finds it also where a new timetable has moved
 * it a little, as the address of the page does.
 */
/**
 * Opens a favourite whose stop is not loaded, by its address: true where it
 * did (or said it is gone), false where the address did not answer, null
 * where the visitor has gone elsewhere meanwhile, as openAddress does.
 */
async function openFavouriteStop(stop) {
  const path = stopPathOf(stop);
  const moves = state.moves;
  const res = await askServer(`api/address?path=${encodeURIComponent(path)}`).catch(() => null);
  if (state.moves !== moves) return null;
  if (res?.status === 404) {
    addressGone(path);
    return true;
  }
  if (!res?.ok) return false;
  const found = await res.json().catch(() => null);
  if (state.moves !== moves) return null;
  if (found?.type !== 'stop') return false;
  select('station', null, { at: found });
  return true;
}

/**
 * Says that the address names nothing now, and looks for the name in it.
 * @param stop of the connections between two stops the address of the one
 *   that is not there, as api/address says it
 */
function addressGone(path, stop = path) {
  hideQuestion(true);
  clearTimeout(panelTimer);
  state.selection = null;
  document.title = withPlainMarks(pageTitle);
  markLost(false);
  $('panel-said').textContent = '';
  askDraw(); // (what was open goes from the map with the next frame)
  shareable(false);
  const gone = path.startsWith('stop/') ? t('address.stopGone') : path.startsWith('line/') ? t('address.lineGone') : path.startsWith('trip/') ? t('address.tripGone') : t('address.gone');
  if (FIXED) {
    goneOnWall(path, gone);
    return;
  }
  if (state.board !== null) setBoard(null, false);
  state.extra = [];
  panel.hidden = false;
  panelHead.replaceChildren();
  panelBody.replaceChildren(el('p', { class: 'panel-empty', text: gone }));
  const named = parseAddress(stop);
  if (!named?.name) return;
  $('controls').classList.add('searching');
  searchField.value = wordsOf(named.name);
  runSearch();
}

let goneTimer = null;

/**
 * Gives a screen on a wall the board its address asks for while that is not
 * open, as its stop is gone or the server does not answer: its share, its
 * further stops and its lines, which it would lose for good otherwise, as the
 * map writes the address anew once it has another size.
 * @returns the board's share, or null where the screen shows the map alone
 */
function boardOfWall(path) {
  const board = readBoard(location.search);
  if (board !== state.board) setBoard(board, false);
  state.extra = board === null ? [] : readStops(location.search, path.slice('stop/'.length));
  state.lines = board === null ? [] : readChoice(new URLSearchParams(location.search).get('lines'));
  return board;
}

/**
 * The same on a screen on a wall, where nobody looks for another one: it says
 * so in the board its address asks for, and asks for the address again now
 * and then, as a later timetable may have it.
 */
function goneOnWall(path, gone) {
  const board = boardOfWall(path);
  panel.hidden = false;
  fillPanel([], ...(board === null ? [el('p', { class: 'panel-empty', text: gone })] : [boardMessage(gone), boardCreditsNode()]));
  const askAfterwards = () => {
    clearTimeout(goneTimer);
    goneTimer = setTimeout(() => {
      if (here() !== path || state.selection) return;
      openAddress(true).then((done) => {
        if (!done) askAfterwards();
      }).catch(askAfterwards);
    }, GONE_ASK_MS);
  };
  askAfterwards();
}

let stepBack = null; // what is to be done once the page has gone a step back by itself; null where it has not
function goStepBack(after = () => {}) {
  stepBack = after;
  history.back();
}

/**
 * Has what writes an address wait while the page goes a step back by itself:
 * the browser does so a moment later, and would undo what came meanwhile.
 * @returns whether it waits; else it is for the caller to do at once
 */
function afterStepBack(action) {
  if (!stepBack) return false;
  const before = stepBack;
  stepBack = () => {
    before();
    action();
  };
  return true;
}
// (so does the click of the very press that shut the search: that of a finger comes in the same moment, and does then
// what it would have done)
document.addEventListener('click', (event) => {
  const { target } = event;
  if (!afterStepBack(() => target.dispatchEvent(new event.constructor(event.type, event)))) return;
  event.stopImmediatePropagation();
  event.preventDefault();
}, true);

// Where to, and where from?
//
// The question for the stop to go to (#430) is asked in the details of the stop
// one starts from (#445), where its button was and where its answer, the list
// of connections, takes their place: a way back to them, the question with
// where it starts, and a field like the one of the header card, with what is
// found below it. So is the one for the stop to start from, by the button
// beside it, whose first answer is where the visitor is; and in the list both,
// for another start or destination. It lies over the details, which stay as they are under it
// (state.asking, .panel.asking): asked for anew every so often, scrolled where
// they were, with the filter they have. On a phone their sheet goes up as far
// as it can while one asks, as the keyboard takes the lower half of the screen,
// and down again after. The search of the card stays what it is meanwhile, and
// the map as well; what is opened from there takes the place of the question.
//
// It is a step of the history of its own, at the same address
// (history.state.where): the device's Back, the way back and Escape end it and
// nothing else, and the list of connections takes its place. Back from what
// was opened over it, or closed with it, brings it again with what was typed
// (askAgain), which stays in the browser as all that is typed into a search.
//
// From where the visitor is: the server is asked for the connections from the
// served stop nearest to them, which the page finds in the list of the search,
// and the page puts the walk from their place before the first ride itself
// (fromPlace in panel.js), as they move. Their place leaves the browser
// neither with a question nor in an address: that is the one from the stop,
// and its step in the history knows that it is from where they are (`mine`).

const CAN_LOCATE = window.isSecureContext && Boolean(navigator.geolocation); // as for the button on the map
const WHENCE_MS = 600; // how long "to this stop" looks for where to start before the question shows meanwhile: longer than that usually takes, with the footpaths
const AROUND = 3; // so many of the stops around them are listed to choose from
const FOOT_WAIT_MS = 2000; // how long it waits for the script that finds walks
const FOOT_AGAIN_MS = 120_000; // how long after that did not come it is asked for again, as the footpaths are (footpaths.js)
const VAGUE_WAIT_MS = 4000; // how long it waits for a better position where the first is a rough one

/** The parts of the question, made when it is asked first: { node, head, body, back, title, from, said } and its search. */
let question = null;
function makeQuestion() {
  const back = el('button', { type: 'button', class: 'panel-back', onclick: (event) => cancelQuestion(event.detail === 0) }, [icon(mdiChevronLeft), el('span')]);
  const title = el('h1');
  const from = el('p', { class: 'sub' });
  const field = el('input', {
    type: 'search', id: 'where-field', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'where-results', 'aria-autocomplete': 'list',
    autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search', placeholder: t('search.stop'),
  });
  // (as the field of the card, see its dir)
  if (rightToLeft()) field.dir = 'auto';
  const results = el('ul', { class: 'search-results', id: 'where-results', role: 'listbox', 'aria-label': t('search.stops') });
  const note = el('p', { class: 'search-note', role: 'status' });
  const said = el('p', { class: 'spoken', role: 'status' });
  const head = el('div', { class: 'panel-head' }, [back, title, from, el('div', { class: 'search' }, [el('span', { class: 'search-sign' }, [icon(mdiMagnify)]), field])]);
  const body = el('div', { class: 'where-body' }, [results, note, said]);
  const node = el('div', { class: 'where', hidden: true }, [head, body]);
  panelHead.after(node);
  question = { node, head, body, back, title, from, said };
  goalSearch = searchIn(field, results, note);
  field.addEventListener('input', () => {
    // (who types does not wait for the position any more, and is not taken away from it)
    // (nobody's, where the keyboard of a phone ends a word as the question goes)
    const { asking } = state;
    if (!asking) return;
    if (asking.wants) Object.assign(asking, { wants: false, own: 'offer' });
    runSearch(goalSearch);
  });
  field.addEventListener('keydown', (event) => searchKeys(goalSearch, event));
  // (looked for anew: what the card's search was asked meanwhile may have overtaken it; and up again where the sheet was
  // pulled down)
  field.addEventListener('focus', () => {
    raiseSheet();
    fitQuestion();
    runSearch(goalSearch);
  });
  field.addEventListener('blur', fitQuestion);
  // (as in the card's search: a tap on a result leaves the field its focus, and a phone its keyboard, until it is chosen)
  results.addEventListener('mousedown', (event) => event.preventDefault());
  sheetDrag(head);
}

/**
 * Asks where to go or where from, in the details, as a step of the history of
 * its own.
 * @param end what is asked for: the 'goal' or the 'start'
 * @param other the other end: { name, lat, lon, id, modes }
 * @param more as showQuestion takes it
 */
function openWhere(end, other, more = {}) {
  history.pushState({ ...(history.state ?? {}), where: { end } }, '', location.href);
  showQuestion(end, other, more);
}

/**
 * Shows the question over the details (see above).
 * @param typed what its field begins with, as the stop looked for before, where there were no connections to it
 * @param by the data-focus of the button that asked, for the keyboard to get back to
 * @param wants whether it goes on by itself as soon as it is known where the visitor is
 * @param focus whether the field gets the keyboard: not where nobody is to type, on a screen where that would cover half of it
 */
function showQuestion(end, other, { typed = '', by = null, wants = false, focus = !wants || matchMedia('(hover: hover) and (pointer: fine)').matches } = {}) {
  if (!question) makeQuestion();
  const { field } = goalSearch;
  // (the sheet as it was, to go back to: null for as high as it is by itself; and of the visitor's own place, to start from,
  // see "own" at placeRows)
  state.asking = { end, other, by, sheet: panel.classList.contains('sized') ? panel.offsetHeight : null, wants: false, own: end === 'start' && CAN_LOCATE ? 'offer' : null, said: '', around: [], far: false };
  const name = sheetName();
  question.back.setAttribute('aria-label', t('panel.back', { name }));
  question.back.lastChild.textContent = name;
  question.title.textContent = end === 'start' ? t('start.title', { stop: other.name }) : t('where.title');
  question.from.textContent = end === 'start' ? '' : placeOf(state.selection) ? t('place.mine') : t('board.from', { stop: other.name });
  question.from.hidden = end === 'start';
  field.setAttribute('aria-label', end === 'start' ? question.title.textContent : t('where.mode', { stop: other.name }));
  field.value = typed;
  question.said.textContent = '';
  listResults(goalSearch, [], [], []);
  question.node.hidden = false;
  question.body.scrollTop = 0;
  panel.classList.add('asking');
  panelHead.inert = panelBody.inert = true;
  raiseSheet();
  if (wants) askOwn(false);
  if (!focus) {
    runSearch(goalSearch);
    return;
  }
  field.focus({ preventScroll: true });
  field.select();
}

/**
 * On a phone the sheet up as far as it goes while one asks where to go, at
 * once: a browser that brings the field clear of its keyboard goes by where
 * the field is as it gets the focus.
 */
function raiseSheet() {
  if (!state.asking || !sheetOpen()) return;
  panel.classList.add('following');
  setSheetHeight(sheetHeights()[2]);
  sheetAtTop = true;
  void panel.offsetHeight;
  panel.classList.remove('following');
  // (the unfolded card gives way, and the sheet goes up with its foot)
  if (card.unfolded) restCard(true);
}

/** What was found, for a screen reader: how many stops, once letters have been typed; else what there is to say of the visitor's own place. */
function sayFound(count) {
  question.said.textContent = count ? t('facts.stops', { count }) : state.asking.own === 'waiting' ? t('panel.loading') : state.asking.said;
}

/**
 * What the question where from lists above the favourites while nothing is
 * typed: the visitor's own place (`own`: on 'offer'; 'waiting' for the
 * position; 'refused', as it cannot be had or is no start, to be tried again;
 * null for not at all), what there is to say of it (`said`), and where it is
 * no start the served stops nearest to it (`around`), with how far they are
 * where none is within a walk (`far`).
 * @param option as listResults makes a row that can be chosen @param stopRow the row of a stop
 */
function placeRows(option, stopRow) {
  const { end, own, said, around, far } = state.asking ?? {};
  if (end !== 'start') return { own: [], around: [] };
  return { around, own: [
    ...(own ? [option(() => askOwn(true), { class: `own ${own}` }, [el('span', { class: 'sign' }, [own === 'waiting' ? icon(mdiCrosshairs) : el('span', { class: 'here' })]), el('span', { class: 'name', text: t('place.mine') })])] : []),
    ...(said ? [el('li', { class: 'own-said', role: 'presentation', text: said })] : []),
    ...(around.length ? [el('li', { class: 'search-heading', role: 'presentation', text: t('search.nearby') }), ...around.map((stop) => stopRow(stop, far ? formatKm(stop.metres) : ''))] : []),
  ] };
}

/** Shows what has become known of the visitor's own place, in the list and for a screen reader. */
function showOwn(known) {
  Object.assign(state.asking, known);
  listResults(goalSearch, ...goalSearch.listed);
  if (!goalSearch.field.value.trim()) sayFound(0);
}

/**
 * Where the visitor is, to start from there: asked of the browser where it is
 * not known yet, and the connections follow by themselves (lookAround).
 * @param tapped whether its row was chosen; else the button "to this stop" was, with the position shown
 */
function askOwn(tapped) {
  if (state.asking.own === 'waiting') return;
  // (the keyboard of a screen goes: there is something to read, not to type)
  if (goalKeyboard) goalSearch.field.blur();
  showOwn({ wants: true, tapped, own: 'waiting', said: '', around: [], since: null, why: null });
  const { position } = state;
  if (watch !== null && position && !position.stale) lookAround();
  // (one that has grown old: the browser says but once that no other comes, and may have by now)
  else if (watch === null || position) {
    startLocating();
    showLocating();
  }
}

/**
 * The stop to start from for connections to `goal` from where the visitor is
 * now, or why there is none (startFrom), with the stops `around` that are
 * listed then; null where the list of stops cannot be loaded. The nearest
 * stop is the one that is so on foot (#449): of more than are listed, as a
 * river may be before the first of them.
 */
async function startNear(goal) {
  const { position, pace } = state;
  startFootWalks();
  const near = await stopsNear(position, goal);
  if (!near) return null;
  let found = startFrom(position, goal, near, pace);
  // (those further around as well where the nearest is further than they want to walk: only then is it sure to be that one)
  for (const minutes of [state.walk, WALKS.at(-1)]) {
    if (!found.start && found.why !== 'walk') break;
    await loadFootpaths(position, found.start ?? goal, minutes);
    const walkTo = footWalks?.to(position, [...near, goal].map(({ lat, lon }) => ({ lat, lon, whole: true })), reachOf(WALKS.at(-1), pace));
    if (walkTo) found = startFrom(position, goal, near, pace, walkTo);
    if (found.mine <= reachOf(minutes, pace)) break;
  }
  return { ...found, around: near.slice(0, AROUND) };
}

// The walks from where the visitor is on the footpaths around them (footpaths.js), once there are connections from there.
let footWalks = null;
let footScript = null; // the promise that it is there, or is not waited for any longer

/**
 * Has the footpaths around a stop loaded, as far as the visitor walks at the
 * most, for the walks from where they are (#449): the server is told of the
 * stop, and only in which square of a kilometre it is. Without them, and until
 * they are there, those walks are reckoned from the straight line.
 * @param minutes how long they walk
 * @returns a promise that is kept once they are there, or are not waited for any longer; it never fails
 */
async function loadFootpaths(place, stop, minutes = state.walk) {
  await startFootWalks();
  await footWalks?.load(place, stop, reachOf(minutes, state.pace));
}

/** Has the script that finds walks loaded. @returns a promise that is kept as that of loadFootpaths is */
function startFootWalks() {
  footScript ??= Promise.race([import('./footpaths.js').then(({ WalksFrom }) => {
    footWalks = new WalksFrom({
      ask: async (query) => {
        const res = await askServer(`api/footpaths?${query}`);
        if (!res.ok) throw new Error(`status ${res.status}`);
        return res.json();
      },
      changed: footpathsCame,
    });
    // (later than it was waited for: the connections are open by then)
    const { selection } = state;
    if (ofJourney(selection) && selection.data) keepFootpaths(selection);
  }, (err) => {
    console.warn('footpaths not started:', err);
    setTimeout(() => { footScript = null; }, FOOT_AGAIN_MS);
  }), new Promise((done) => { setTimeout(done, FOOT_WAIT_MS); })]);
  return footScript;
}

// ---------- the ways of a list of connections on the map (#438) ----------

// The map shows the ways of all connections of a list, or of those a board has
// room for, side by side where kinds of transport share them. The list has
// them without their ways, which are asked for by their rides (api/ways), some
// connections at a time, and kept: those of the next minutes are mostly the
// same.
const WAYS_ASKED = 8;
// (after that they are asked for anew: a new timetable may give the id of a trip to another)
const WAYS_KEEP_MS = 60 * 60_000;
const WAYS_AGAIN_MS = 30_000; // where there was no answer
const waysKept = new Map(); // by the two stops and the rides: { way, at }, as waysShown takes them
let layOutWays = null; // layOut of strands.js, once it is there
let placeNamesOnWays = null; // and its placeLabels, placeStopNames and nearestWay
let placeStopsOnWays = null;
let nearestOnWays = null;
let strandsScript = null;

const wayKey = ({ start, goal }, rides) => `${placeAsked(start)} ${placeAsked(goal)} ${rides}`;

/** Has the map show the ways of these connections of a list, and the vehicles of their rides stand out (`onMap` of the selection). */
function showWays(selection, connections) {
  const before = pickedQuery();
  selection.onMap = { ...selection.onMap, connections, trips: connections.map((one) => tripsAsked(ridesAsked(one))), size: boardSize() };
  pickedChanged(before);
  takeWays(selection);
  askWays(selection);
  // (the script that lays them out did not come with them: once more)
  if (layOutWays || selection.askingWays || !selection.onMap.ways.length) return;
  startStrands().then(() => {
    if (state.selection === selection && !selection.left) takeWays(selection);
  });
}

/** The ways of the connections on the map as far as they are there; laid out where they are others than before. */
function takeWays(selection) {
  const { onMap } = selection;
  const list = fromHere(selection);
  const { ways, next, coming, changes, lines, walks, missing } = waysShown(list, onMap.connections, (rides) => waysKept.get(wayKey(selection, rides))?.way, connectionsShown(list, now()));
  const fresh = ways.filter((way) => !onMap.ways?.includes(way));
  const there = [...new Set(coming.map(({ before }) => before))]; // (as api/ways has it once where two come the same way)
  const same = !fresh.length && ways.length === onMap.ways?.length && there.every((before) => onMap.laidComing?.includes(before));
  Object.assign(onMap, { ways, next, coming, changes, walks, lines, missing });
  if (!same || (!onMap.laid && layOutWays)) {
    onMap.laidWays = ways;
    onMap.laidComing = there;
    onMap.laid = layOutWays?.(ways, MODES, there.map((before) => ({ mode: coming.find((one) => one.before === before).mode, path: before.path }))) ?? null;
  }
  fitList(selection, fresh);
  askDraw();
}

/** Asks for the ways of the connections on the map that are not there yet, or have been for long: one question at a time. */
async function askWays(selection) {
  const { onMap } = selection;
  // (once the details have an answer again: that of the map, which follows it, may still be to come)
  if (selection.askingWays || heldShown(selection) || Date.now() - selection.waysFailed < WAYS_AGAIN_MS) return;
  const old = (kept) => !(Date.now() - kept?.at < WAYS_KEEP_MS);
  const asked = onMap.connections.map(ridesAsked).filter((rides) => old(waysKept.get(wayKey(selection, rides)))).slice(0, WAYS_ASKED);
  if (!asked.length) return;
  selection.askingWays = true;
  const query = new URLSearchParams([...asked.map((rides) => ['rides', rides]), ['from', placeAsked(selection.start)], ['to', placeAsked(selection.goal)], ['pace', state.pace]]);
  const [res] = await Promise.all([askServer(`api/ways?${query}`).catch(() => null), startStrands()]);
  const answer = res?.ok ? await res.json().catch(() => null) : null;
  selection.askingWays = false;
  if (answer) keepWays(selection, asked, answer);
  else selection.waysFailed = Date.now();
  if (state.selection !== selection || selection.left) return;
  takeWays(selection);
  if (answer) askWays(selection);
}

/** Keeps the ways of an answer of api/ways: one that another connection takes as well as the same, so that it is drawn once. */
function keepWays(selection, asked, { ways, before = [], connections }) {
  const shown = new Set(state.selection?.onMap?.connections.map((one) => wayKey(state.selection, ridesAsked(one))));
  for (const [key, { at }] of waysKept) if (!shown.has(key) && Date.now() - at >= WAYS_KEEP_MS) waysKept.delete(key);
  const known = new Map([...waysKept.values()].flatMap(({ way }) => way?.rides ?? []).map((way) => [`${way.mode} ${way.path}`, way]));
  const same = ways.map((way) => known.get(`${way.mode} ${way.path}`) ?? way);
  asked.forEach((rides, k) => {
    const found = connections[k];
    waysKept.set(wayKey(selection, rides), { way: found && { ...found, rides: found.rides.map((way) => same[way]), before: found.before?.map((way) => before[way]) }, at: Date.now() });
  });
}

/** Has the script that lays ways out side by side loaded; without it they are drawn on each other. @returns a promise that never fails */
function startStrands() {
  strandsScript ??= import('./strands.js').then(({ layOut, nearestWay, placeLabels, placeStopNames }) => {
    layOutWays = layOut;
    placeNamesOnWays = placeLabels;
    placeStopsOnWays = placeStopNames;
    nearestOnWays = nearestWay;
  }, (err) => {
    console.warn('strands not started:', err);
    strandsScript = null;
  });
  return strandsScript;
}

/** The footpaths around the visitor have come: the walks of what is open are along them now. */
function footpathsCame() {
  const { selection } = state;
  if (!ofJourney(selection) || !selection.mine || !selection.data || selection.left) return;
  selection.here = null;
  if (ownWalks(selection) !== selection.walksShown) showSelection();
  draw();
}

/** Has the footpaths loaded that connections from where the visitor is need: further ones where they walk further than they want (fromPlace). */
function keepFootpaths(selection) {
  const place = selection.mine ? placeOf(selection) : null;
  if (!place) return;
  const { beyond, farther } = fromHere(selection);
  loadFootpaths(place, selection.start, beyond || farther ? WALKS.at(-1) : state.walk);
}

/** With the position there: on to the connections from it, or what stands in the way of that. */
async function lookAround() {
  const { asking } = state;
  const { other } = asking;
  const at = (asking.looks = (asking.looks ?? 0) + 1);
  asking.since ??= Date.now();
  const found = await startNear(other);
  if (state.asking !== asking || !asking.wants || asking.looks !== at) return;
  if (found?.start) {
    chooseEnd(found.start, found.mine);
    return;
  }
  // (the first position is often a rough one, and a better one on its way)
  const waited = Date.now() - asking.since;
  if (found?.why === 'vague' && waited < VAGUE_WAIT_MS) {
    clearTimeout(asking.timer);
    asking.timer = setTimeout(() => {
      if (state.asking === asking && asking.wants && state.position) lookAround();
    }, VAGUE_WAIT_MS - waited);
    return;
  }
  const { why, walk, around } = found ?? {};
  const onFoot = walk ? `${t('walk.minutes', { count: walk.minutes })} · ${t('walk.metres', { metres: walk.metres })}` : '';
  showOwn({ wants: false, why, ...(!found ? { own: 'refused', said: t('search.failed') }
    : why === 'vague' ? { own: null, said: t('place.vague'), around, far: false }
      : why === 'far' ? { own: null, said: t('place.none', { count: WALKS.at(-1) }), around, far: true }
        // (at the very stop to go to it is not offered; who asks for it is told how near it is)
        : why === 'there' && !asking.tapped ? { own: null } : { own: 'refused', said: onFoot }) });
}

/**
 * Another position after it was said that the one before is a rough one, or
 * that no stop is near it: where that is no longer so, their own place is
 * offered again. Not taken: the visitor may have the next best stop in mind
 * by now, or be typing.
 */
async function lookAgain(asking) {
  const found = await startNear(asking.other);
  if (state.asking !== asking || asking.wants || !asking.why || !found || found.why === 'vague' || found.why === asking.why) return;
  showOwn({ own: 'offer', said: '', around: [], why: null });
}

/** That the position cannot be had, and why, where the question waits for it. @returns whether it does */
function placeRefused(text) {
  const { asking } = state;
  if (!asking?.wants) return false;
  Object.assign(asking, { wants: false, own: 'refused', said: text });
  showOwn({});
  return true;
}

/** The visitor's position has come, moved or gone: on with the question that waits for it, and with connections from there. */
function placeMoved() {
  const { asking, selection, position } = state;
  if (asking?.wants) {
    if (position) lookAround();
    // (switched off by the button on the map)
    else showOwn({ wants: false, own: 'offer' });
  } else if (position && ['vague', 'far'].includes(asking?.why)) lookAgain(asking);
  if (!ofJourney(selection) || !selection.mine || !selection.data || selection.left) return;
  keepFootpaths(selection);
  // (each second by a step or two: drawn anew only where that changes the minutes one walks; the map draws the walk as it is)
  if (ownWalks(selection) !== selection.walksShown) showSelection();
}

/** While the keyboard of a screen is up, the last of what is found can be scrolled to above it. */
let goalKeyboard = false;
function fitQuestion() {
  if (!question) return;
  const view = window.visualViewport;
  // (as of the card's search: see fitSearchDrop)
  const typing = view && state.asking && document.activeElement === goalSearch.field && Math.abs(view.scale - 1) < 0.01;
  goalKeyboard = Boolean(typing) && innerHeight - view.height - view.offsetTop >= 100;
  const covered = goalKeyboard ? Math.max(0, Math.ceil(question.body.getBoundingClientRect().bottom - view.offsetTop - view.height)) : 0;
  question.body.style.paddingBottom = question.body.style.scrollPaddingBottom = covered ? `${covered}px` : '';
}
window.visualViewport?.addEventListener('resize', fitQuestion);
window.visualViewport?.addEventListener('scroll', fitQuestion);

/**
 * Takes the question away, and the details are there again as they are.
 * @param keep whether its step stays in the history, under what is opened
 *   next: with what was typed, for Back
 */
function hideQuestion(keep = false) {
  const { asking } = state;
  if (!asking) return;
  const { field } = goalSearch;
  if (keep && history.state?.where && !stepBack) history.replaceState({ ...history.state, where: { end: asking.end, typed: field.value } }, '', location.href);
  state.asking = null;
  goalSearch.turn = 0;
  // (a keyboard on the screen goes away)
  if (question.node.contains(document.activeElement)) document.activeElement.blur();
  question.node.hidden = true;
  panel.classList.remove('asking');
  panelHead.inert = panelBody.inert = false;
  if (!sheetOpen()) return;
  if (asking.sheet === null) {
    // (at its highest no longer, from now on: the header card may shrink meanwhile, as its search shuts)
    sheetAtTop = false;
    restNatural(false);
  } else restSheet(Math.min(asking.sheet, sheetHeights()[2]));
}

/**
 * Back from the question to the details it was asked in, and with its step in
 * the history gone.
 * @param keyboard whether by the keyboard, which gets back to what opened it
 */
function cancelQuestion(keyboard) {
  const { asking } = state;
  hideQuestion();
  goStepBack();
  if (keyboard) focusWhere(asking);
}
/** The keyboard back to the button that asked: at the foot of a stop's details, or the end of a list that was to be another. */
const focusWhere = ({ by, end }) => ([by, end, end === 'start' ? 'whence' : 'where'].map((name) => name && panel.querySelector(`[data-focus="${name}"]`)).find(Boolean) ?? panel).focus({ preventScroll: true });

/**
 * The very stop one asks from chosen on the map or in the search of the card:
 * its departures, which are there under the question, so that only this goes.
 * @returns whether it was that stop
 */
function backToAsked(stop) {
  const { type, data } = state.selection ?? {};
  if (!state.asking || type !== 'station' || !(stop.id ? stop.id === data.id : sameStop(stop, data))) return false;
  cancelQuestion(false);
  return true;
}

/**
 * The end asked for chosen: the connections take the place of the question
 * (showAddress), or of the list it was asked in.
 * @param mine of the stop nearest to the visitor, to start from where they are, how far it is on foot (startFrom): to say so,
 *   and for as long as they are near it (`mine` of select, placeOf, fromPlace)
 */
function chooseEnd(stop, mine = false) {
  const { end, other } = state.asking;
  const list = state.selection.type === 'journeys' ? state.selection : null;
  // (another destination, and the start stays what it is)
  const ends = end === 'start' ? { start: stop, goal: other, mine } : { start: other, goal: stop, mine: list?.mine ?? false };
  const from = list ? list.from : sheetName();
  // (a list that has not loaded has no step of its own to take, unless one was held for it: that is the one of what it was opened from)
  const held = !list || Boolean(list.loaded) || stepHeld;
  const go = () => {
    stepHeld = held;
    select('journeys', null, { ...ends, when: list?.when, from });
  };
  hideQuestion();
  if (list) goStepBack(go);
  else go();
}

/**
 * "To this stop": the connections there from where the visitor is, at once
 * where that is shown on the map and known; else, and where it takes a moment
 * to find where to start, the question where from, which goes on to them by
 * itself where their position is on its way.
 * @param by the data-focus of the button
 */
async function openWhence(by) {
  const goal = startOf(state.selection.data);
  const { moves, position } = state;
  if (position && !position.stale) {
    const found = await Promise.race([startNear(goal), new Promise((done) => setTimeout(done, WHENCE_MS))]);
    if (state.moves !== moves || state.asking || stepBack || !state.selection?.data) return;
    if (found?.start) {
      select('journeys', null, { start: found.start, goal, mine: found.mine, from: sheetName() });
      return;
    }
  }
  openWhere('start', goal, { by, wants: watch !== null });
}

/** The way back, in place of the list: from its destination to its start, at the time chosen for it. From a stop, also where it was from where the visitor is. */
function swapEnds(byKeyboard) {
  const { start, goal, from, loaded, when } = state.selection;
  stepHeld ||= Boolean(loaded);
  select('journeys', null, { start: goal, goal: start, when, from });
  if (byKeyboard) focusNext = 'swap';
}

/**
 * The question again where the page is at its step and shows the details it
 * was asked in: after Back from what was opened over it, after Forward, and
 * after a reload. The field gets the keyboard where that brings no keyboard
 * onto the screen, and the visitor is not typing elsewhere by then.
 */
function askAgain() {
  const step = history.state?.where;
  const { selection } = state;
  if (!step || state.asking || stepBack || stepHeld || state.board !== null || state.display || !selection?.data || selection.path !== here()) return;
  // (of a step kept by an earlier version of the page, which asked for no other: where to)
  const end = step.end ?? 'goal';
  const other = selection.type === 'journeys' ? selection[end === 'start' ? 'goal' : 'start'] : selection.type === 'station' ? startOf(selection.data) : null;
  const idle = [document.body, map.getCanvas()].includes(document.activeElement) || panel.contains(document.activeElement);
  if (other) showQuestion(end, other, { typed: step.typed ?? '', focus: idle && matchMedia('(hover: hover) and (pointer: fine)').matches });
}

/**
 * Whether the details open are what the address and its step in the history
 * name, as they name it: the same board, lines of a stop and arrival, and
 * connections from where the visitor is or from the stop, at the same time; and are not left
 * for others that are still to come.
 */
function shownAtStep() {
  const { selection } = state;
  const { arrival, mine } = history.state ?? {};
  return Boolean(selection?.data) && !selection.left && selection.path === here()
    && readBoard(location.search) === state.board && (new URLSearchParams(location.search).get('lines') ?? '') === choiceValue(state.lines)
    && arrival?.trip === selection.arrival?.trip && arrival?.call === selection.arrival?.call && Boolean(mine) === Boolean(selection.mine)
    && (selection.type !== 'journeys' || sameWhen(selection));
}

// Back and forward: what the address names now is opened, or what is open closed.
addEventListener('popstate', () => {
  if (stepBack) {
    const after = stepBack;
    stepBack = null;
    after();
    return;
  }
  // (from the question where to go to the details it was asked in, which are there under it, or from them on to it)
  const { asking } = state;
  const asked = Boolean(asking);
  const typing = asked && question.node.contains(document.activeElement);
  hideQuestion();
  if (shownAtStep() && asked !== Boolean(history.state?.where)) {
    // (the time chosen for the list may have passed while the question lay over it)
    writeWhen(state.selection);
    if (!asked) askAgain();
    else if (typing && matchMedia('(hover: hover) and (pointer: fine)').matches) focusWhere(asking);
    return;
  }
  stepHeld = false;
  state.moves = (state.moves ?? 0) + 1;
  // (an answer for the details of the address left would show them again: not waited for; see "a connection lost")
  // (and their way back leads nowhere any more: the page is at another address, whose details come)
  if (state.selection) {
    state.selection.turn = (state.selection.turn ?? 0) + 1;
    state.selection.left = true;
    clearTimeout(panelTimer);
  }
  closeChoice();
  closeLeave();
  // (what the search was to add a stop to is gone)
  if (state.adding) closeSearch();
  if (here()) openAddress();
  else if (savedStep()) openSaved(true);
  else if (!panel.hidden) closePanel();
});

// The share button: on a phone, the phone's own sheet shares the address, of
// a connection in a message that has all of its rides (connectionMessage,
// #477); on a computer the address is copied, and a note says so for a moment.
const shareButton = $('panel-share');
const copiedNote = $('panel-copied');
let copiedTimer = null;

/**
 * Shows the share button where what is open has an address, a stop or a
 * line; a stop and connections can be a board as well (boardable, see "the
 * board").
 */
function shareable(yes, board = false) {
  shareButton.hidden = !yes;
  if (!yes) copiedNote.hidden = true;
  panel.classList.toggle('shareable', yes);
  panel.classList.toggle('boardable', board);
  showFavourite();
  showBoardButton();
}

// The button that makes the details of a stop, or the connections to one, a
// board, and the board the details again (#81, #438): in their corner, beside the heart and the share
// button, as it changes what the details are, as they do; in the same place
// on the board, its arrows turned inward. Not on a screen on a wall, where
// nothing is to be touched (style.css). A screen reader hears "Als Tafel
// zeigen", pressed on the board.
const boardButton = $('panel-board');
boardButton.addEventListener('click', () => {
  if (!state.selection?.left) setBoard(state.board === null ? boardWas : null);
});

/** Shows the button of the board where what is open can be one, as the board is shown or not. */
function showBoardButton() {
  const on = state.board !== null;
  boardButton.hidden = !panel.classList.contains('boardable');
  boardButton.setAttribute('aria-pressed', String(on));
  boardButton.replaceChildren(icon(on ? mdiArrowCollapse : mdiArrowExpand));
}

// The heart before the share button (#245): a stop, a line or the connections
// of a route (#476) are made a favourite with it, and are one no longer. An
// open connection, which has its day and its times, has a bookmark there
// instead: it is a plan, and goes by itself. A note says where either is to be
// found, for a moment, as the one of the share button does.
const favouriteButton = $('panel-favourite');
const favouriteNote = $('panel-favourited');

/** Whether a stop of a list (a trip's, a line's: with its name and place) is a favourite, which it then draws as a heart. */
function favouriteStop(stop) {
  return stop.lat !== undefined && isFavourite(favourites, 'stops', stop);
}

/** What is open as it is kept: { kind, item } of a stop, a line or a route as a favourite, or of one connection ('connections', saved.js), else null. */
function openFavourite() {
  const selection = state.selection;
  if (!selection?.data) return null;
  if (selection.type === 'station') return { kind: 'stops', item: stopFavourite(selection.data, openStop(selection.data).modes, state.lines) };
  if (selection.type === 'line') return { kind: 'lines', item: lineFavourite(selection.data) };
  if (selection.type === 'journeys') return { kind: 'routes', item: routeFavourite(selection.data, Boolean(selection.mine)) };
  if (selection.type === 'connection') {
    // (not one of another day, which would be gone again at once)
    const item = savedItem(selection.data);
    return isSaved(saved, item.path) || keptOn([item], now(), dayOf).length ? { kind: 'connections', item } : null;
  }
  return null;
}

/** Whether what is open is kept (openFavourite). */
const isKept = ({ kind, item }) => (kind === 'connections' ? isSaved(saved, item.path) : isFavourite(favourites, kind, item));

/** Shows the heart, or the bookmark, where what is open can be kept: filled where it is. */
function showFavourite() {
  const open = shareButton.hidden ? null : openFavourite();
  favouriteButton.hidden = !open;
  panel.classList.toggle('favourable', open !== null);
  if (!open) {
    favouriteNote.hidden = true;
    return;
  }
  const yes = isKept(open);
  // (what it says of the details that were open before, as one goes back from a connection to its list)
  if (!yes) favouriteNote.hidden = true;
  const saves = open.kind === 'connections';
  const label = saves ? (yes ? t('saved.remove') : t('saved.save')) : yes ? t('panel.unfavourite') : t('panel.favourite');
  favouriteButton.title = label;
  favouriteButton.setAttribute('aria-label', label);
  favouriteButton.classList.toggle('on', yes);
  favouriteButton.classList.toggle('saves', saves);
  favouriteButton.replaceChildren(icon(saves ? (yes ? mdiBookmark : mdiBookmarkOutline) : yes ? mdiHeart : mdiHeartOutline));
}

favouriteButton.addEventListener('click', () => {
  const open = state.selection?.left ? null : openFavourite();
  if (!open) return;
  const yes = !isKept(open);
  if (open.kind === 'connections') keepSaved((kept) => withSaved(kept, open.item, yes));
  else {
    favourites = withFavourite(favourites, open.kind, open.item, yes);
    // (the lines it kept, still to come where the page shows the answer it was sent with: not chosen once it is no favourite)
    delete state.selection?.linesWanted;
    keepFavourites();
  }
  showFavourite();
  // (one note at a time under the buttons; none where the heart goes empty, which says it)
  copiedNote.hidden = true;
  favouriteNote.textContent = open.kind === 'connections' ? t('saved.saved') : t('panel.favourited');
  favouriteNote.hidden = !yes;
  clearTimeout(copiedTimer);
  if (yes) copiedTimer = setTimeout(() => { favouriteNote.hidden = true; }, 2000);
});

// (another tab of the page has kept one, or has one no longer)
window.addEventListener('storage', ({ key }) => {
  if (key !== SAVED_KEY && key !== null) return;
  saved = storedSaved() ?? saved;
  showFavourite();
  showSaved();
});

shareButton.addEventListener('click', async () => {
  if (state.selection?.left) return;
  // (the address alone, without the settings of this page; of connections with the time they are for, #470)
  const when = whenIn(state.selection);
  const url = new URL(`${here()}${when ? `?${when}` : ''}`, document.baseURI).href;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    // (a connection as a text that says what it is, with the link in it, #477: an app takes the one or the other where it gets both)
    const { type, data } = state.selection;
    navigator.share(type === 'connection' && data ? { text: connectionMessage(data, url, drawing()) } : { title: document.title, url }).catch(() => {});
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    return;
  }
  copiedNote.hidden = false;
  favouriteNote.hidden = true;
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => {
    copiedNote.hidden = true;
  }, 2000);
});

/**
 * Opens the details of a trip, a station or a line.
 * @param id of a trip or a station; null for a line, and for a station of the search
 * @param more what else there is to know: of a line what it is ({ line }),
 *   of a station of the search where it is ({ at }); and { counted: true } for
 *   what the address the page was loaded at names, whose visit the server has
 *   counted already (#158), and { kept: true } where the map stays where the
 *   address of a display put it; { answer } the first answer of the details,
 *   as the page was sent with it (takeSent); of connections { fit: false }
 *   where the map does not go to their ways (fitList)
 */
function select(type, id, more = {}) {
  state.moves = (state.moves ?? 0) + 1;
  // (opened, not gone back to by the address: see focusBack)
  if (!more.addressed) focusBack = null;
  if (state.asking && question.node.contains(document.activeElement)) panel.focus({ preventScroll: true });
  hideQuestion(true);
  closeChoice();
  closeLeave();
  // (an address that was to load once the connection is back gives way to this; what was said of the last goes)
  state.addressPending = false;
  $('panel-said').textContent = '';
  // (the details it is opened from, as they are, to go back to while it has not loaded: backFromFailed)
  const back = more.from && state.selection?.data ? { selection: state.selection, view: state.view, lines: state.lines, board: state.board } : null;
  // (the further stops of a board are those of the address it was opened with, else none: see "a board of several stops")
  state.extra = type === 'station' ? (more.stops ?? []) : [];
  // (a board is of a stop, or of connections whose address has one: what else is opened is shown as details, at an address of its own; that of the board stays as it was, the step back to it)
  if (state.board !== null && !(type === 'station' || (type === 'journeys' && more.addressed))) setBoard(null, false);
  // The row that was activated is about to go: keep the keyboard focus in the panel.
  if (panelBody.contains(document.activeElement) || panelHead.contains(document.activeElement)) panel.focus({ preventScroll: true });
  // (what they are opened from, to have the focus back when they close)
  if (panel.hidden) panelOpener = document.activeElement === document.body ? null : document.activeElement;
  const picked = pickedQuery();
  state.selection = { type, id, data: null, opening: true, ...(type === 'journeys' && { fit: true }), ...more, back };
  keepInSight(state.selection);
  delete state.selection.stops;
  delete state.selection.answer;
  // (the lines of a stop to show: as the address asks, else as its favourite keeps them, see loadSelection)
  state.lines = type === 'station' ? (more.lines ?? []) : [];
  // (its next departures, unless it is opened again at a step that showed all its lines: showView)
  state.view = type === 'station' && more.view === 'lines' ? 'lines' : 'departures';
  state.selection.linesAsked = more.lines !== undefined;
  delete state.selection.lines;
  // (the ring around the chosen vehicle, with the next frame: not with the server's answer)
  askDraw();
  pickedChanged(picked);
  // (a stop and a line have their addresses once the server has said what they are: loadSelection; a trip has none)
  shareable(false);
  panel.hidden = false;
  markLost();
  // (the connections kept are in the page: see "connections kept")
  if (type === 'saved') {
    beginSaved(state.selection);
    return;
  }
  // (the page of an address, with their first answer in it, #333: shown as it came, the map on them once it is there, and
  // asked for anew at once; a connection as its list has it, #430, whose map waits for its rides, see fitConnection)
  if (more.answer) {
    state.selection.unplaced = type !== 'connection';
    takeAnswer(state.selection, more.answer, true, more.answer.now ?? null);
    loadSelection();
    return;
  }
  // (what the row they were opened by knew of them, until they are there: see failedHead)
  passWhen(state.selection);
  showHeadOf(state.selection);
  // (connections take a moment to be searched for: the room of the list at once, and only after a while that they load, #430)
  if (type === 'journeys') waitForList(state.selection);
  else panelBody.replaceChildren(el('p', { class: 'panel-empty', text: t('panel.loading') }));
  loadSelection(true);
}

/** The head of details that are on their way, from what is known of them. */
function showHeadOf(selection) {
  panelHead.replaceChildren(failedHead(selection));
  showWayBack();
  mainHeading();
}

/** The room of a list of connections while it is on its way, so that nothing moves as it comes; that it loads once that takes a while. */
function waitForList(selection) {
  const board = state.board !== null ? boardMessage('') : null;
  const said = board?.querySelector('.panel-empty') ?? el('p', { class: 'panel-empty' });
  panelBody.replaceChildren(board ?? el('div', { class: 'list-room' }, [said]));
  setTimeout(() => {
    if (state.selection !== selection || !said.isConnected) return;
    said.textContent = t('panel.loading');
    say(t('panel.loading'));
  }, SLOW_MS);
}

/** Whether the page goes on asking a busy server by itself: on a board, which has no button for it, and on a wall, where nobody presses one. */
const asksOn = () => FIXED || state.board !== null;

/**
 * In place of a list of connections (#430) that the search of the server had
 * no room for: that the page asks again by itself, as long as it does
 * (BUSY_MS), and a button to ask at once, which begins that anew. A board has
 * no button, and goes on asking.
 */
function showBusy(selection) {
  const again = (selection.busy = (selection.busy ?? 0) + 1) <= BUSY_MS.length || asksOn();
  const text = busyText(again, { t });
  say(text);
  if (state.board !== null) {
    fillPanel([failedHead(selection)], boardMessage(text, ' busy'), boardCreditsNode());
    return;
  }
  fillPanel([failedHead(selection)], el('div', { class: 'list-room' }, [el('p', { class: 'panel-empty busy', text }), retryButton(() => {
    selection.busy = 0;
    return loadSelection(true);
  })]));
  focusRetry();
}

/**
 * Where the details of what is chosen come from.
 * @param open whether it is the first request for a stop or a line that is
 *   opened: the server counts that as a visit of its address, where visits
 *   are counted (#158). A trip has no address.
 */
function selectionUrl({ type, id, line, at, route, fromTrip, arrival, near, start, goal, since, before, when, directionsAnew }, open = false, first = false, lines = state.lines, later = false) {
  // (the connections from a stop to another, #430, from now, or for the time chosen for them, #470; the later ones from `since` on, the ones before them up to `before`; not counted as a visit;
  // on a wall from when one can be at the stop, #438, who leaves with the minute it is: "leave now" stays for as long)
  if (type === 'journeys' && HOME && !before && (when?.kind ?? 'leave') === 'leave') since ??= (when?.at ?? Math.floor(now() / 60) * 60) + HOME * 60;
  const which = since ? { since } : before ? { before, ...(when?.kind === 'arrive' ? { arrive: when.at } : {}) } : !when ? {} : when.kind === 'last' ? { last: when.night.replaceAll('-', '') } : when.kind === 'arrive' ? { arrive: when.at } : { since: when.at };
  if (type === 'journeys') return `api/journeys?${new URLSearchParams({ from: placeAsked(start), to: placeAsked(goal), ...setNow(), ...which })}`;
  // (one of them, by its rides: not counted either)
  if (type === 'connection') return `api/connection?${new URLSearchParams({ rides: id, from: placeAsked(start), to: placeAsked(goal), ...setNow() })}`;
  if (type === 'trip') return `api/trip?id=${encodeURIComponent(id)}${open ? '&open=1' : ''}`;
  // (a line is its name, its mode and its operator together, and its place where lines of the name are in places
  // apart, #152; where it runs is asked for until it is known, #148)
  if (type === 'line') return `api/line?${new URLSearchParams({ name: line.name, mode: line.mode, agency: line.agency, ...(line.at ? { at: line.at.join(',') } : {}), ...(route ? {} : { route: '1' }), ...(open ? { open: '1' } : {}), ...(first && fromTrip ? { trip: fromTrip } : {}) })}`;
  // (only the lines chosen, #164; once, with the first answer, which lines and directions there are, and with the stops close
  // by again where others are now, askAfresh; and all
  // lines with their next departures while they are shown, #255, which a board does not)
  // (and now and then those after them, for while the connection is lost, #364; of all lines too, where they can be shown)
  const choice = `${lines.length ? `&lines=${choiceValue(lines)}` : ''}${first || directionsAnew ? '&directions=1' : ''}${(state.view === 'lines' || (later && !FIXED)) && state.board === null ? '&list=lines' : ''}${later ? '&later=1' : ''}`;
  // (from a trip's arrival, #428: the trip, its call there, the minutes to change and the start the list has; and the stops
  // close by, which stay for the visit from the trip, as after the cross; neither for a board, which is from now)
  const around = state.board !== null ? '' : `${arrival ? `&${new URLSearchParams({ trip: arrival.trip, call: arrival.call, change: state.change, ...(arrival.since ? { since: arrival.since } : {}) })}` : ''}${arrival || near ? `&near=1&pace=${state.pace}&walk=${state.walk}` : ''}`;
  return `${at ? `api/departures?at=${placeAsked(at)}` : `api/departures?station=${encodeURIComponent(id)}`}${open ? '&open=1' : ''}${choice}${around}`;
}

async function loadSelection(first = false) {
  const selection = state.selection;
  if (!selection) return;
  passWhen(selection);
  // (nor for their refresh with half of what a rider is about to set: once the sheet closes, see askAfresh)
  if (travelDialog.open && askWaits?.selection === selection) return;
  if (selection.type === 'saved') {
    renewSaved();
    return;
  }
  // (until a first answer has come, every try is the first: what failed to load opens as it would have, see "a connection lost")
  first ||= !selection.loaded;
  clearTimeout(panelTimer);
  // (the further stops of a board alongside, so that it is drawn once with all of them)
  const further = selection.type === 'station' && state.board !== null && state.extra.length ? loadBoardStops() : null;
  // (an answer that was overtaken by a later question, as after a change of the lines chosen, is not shown)
  const turn = (selection.turn = (selection.turn ?? 0) + 1);
  // (the lines a favourite keeps, where the page shows the answer it was sent with: chosen once their answer comes, see takeAnswer)
  const wanted = selection.linesWanted ?? null;
  // (when it was asked: while the connection is lost, the map's question waits for theirs, see poll)
  const begun = (selection.askedAt = Date.now());
  let answered = false;
  try {
    // (while it is asked, a retry waits for it: one question at a time, a visit counted once)
    const asked = askServer(selectionUrl(selection, first && !selection.counted, first, wanted ?? state.lines, asksLater(selection, wanted ?? state.lines, first)));
    selection.asking = asked;
    const res = await asked.finally(() => {
      if (selection.asking === asked) selection.asking = null;
    });
    const data = res.ok ? await res.json() : null;
    answered = true;
    await further;
    if (state.selection !== selection || selection.turn !== turn) return; // user moved on meanwhile
    // (an answer, whatever it says: the connection works, tries count from the start again, and the map's question,
    // which waited for theirs, follows at once, #365)
    selection.unanswered = false;
    detailTries = 0;
    if (connectionLost()) poll();
    // (a connection's trips are those of another one by now, as a new timetable gives their ids anew: never shown as the one that is open)
    const another = selection.type === 'connection' && data && selection.data && data.path !== selection.data.path;
    if (data && !another) {
      // (asked with a favourite's lines that are not wanted any more, as its heart was taken away meanwhile: asked again with
      // those chosen, rather than shown as theirs)
      if (wanted && selection.linesWanted !== wanted) {
        loadSelection();
        return;
      }
      if (wanted) {
        delete selection.linesWanted;
        state.lines = wanted;
        if (!state.display) history.replaceState(history.state, '', `${location.pathname}${boardQuery(location.search, state.board, state.extra, state.lines, whenHere())}`);
        if (choiceDialog.open) renderChoice();
      }
      if (takeAnswer(selection, data, first)) return;
    } else if (another || (selection.type === 'connection' && selection.data && res.status === 404)) {
      // (its trips are in the timetable no more, as after a new one: its address, which finds it by its lines and times, asked
      // again, and not answered with what the page holds of it)
      visited.delete(selection.path);
      state.selection = null;
      openAddress();
      return;
    } else if (first && selection.type === 'journeys' && res.status === 503) showBusy(selection);
    // (a list for other minutes, another pace or another longest walk that the server has no room for: said above the one
    // there is, which is quiet)
    else if (selection.type === 'journeys' && res.status === 503) {
      selection.busy = (selection.busy ?? 0) + 1;
      if (journeysContext().waiting) {
        showSelection();
        say(busyText(journeysContext().busy === 'again', { t }));
      }
    }
    else if (first) {
      panelBody.replaceChildren(el('p', { class: 'panel-empty', text: t('panel.noData') }));
      // (no station where the search has one: its list is of another timetable than the server's)
      if (selection.at) forgetSearchList();
    } else if (heldShown(selection) || (res.status === 404 && (selection.type === 'journeys' || state.board !== null))) {
      // (what the page holds, which the server does not answer: where its id is not in the timetable now, as after a new
      // one, its address is asked again, which may name it still, #178, or says that it is gone; another error is no
      // answer, as the card says too. Connections, and a board, which may be open for days, also while the connection works)
      if (res.status === 404) {
        hideQuestion(true);
        // (else the address would be answered with what the page holds of them, openAddress)
        if (selection.type === 'journeys') visited.delete(selection.path);
        state.selection = null;
        openAddress();
        return;
      }
      disconnected(selection);
    }
  } catch (err) {
    console.warn('details not loaded:', err);
    if (state.selection === selection && selection.turn === turn) {
      // (no answer at all, as where the connection is lost: theirs is the question that tries it, see detailsFirst)
      if (!answered) selection.unanswered = true;
      disconnected(selection);
    }
  }
  // (it has its first answer, or there is none: standingOut)
  selection.opening = false;
  // (a stop's departures for while the connection is lost soon after its first answer, which came without them; while
  // no answer comes at all, sooner, #365; one without the realtime data that the map's answers have meanwhile, as where it was
  // asked for just before those came, sooner too, #462)
  const pause = selection.busy ? BUSY_MS[selection.busy - 1] ?? (selection.data || asksOn() ? JOURNEYS_REFRESH_MS : undefined) : selection.failing && selection.unanswered ? retryIn(begun, ++detailTries) : selection.laterSoon ? LATER_FIRST_MS : delaysDue(selection) ? RETRY_NO_REALTIME_MS : selection.type === 'journeys' ? JOURNEYS_REFRESH_MS : PANEL_REFRESH_MS;
  if (state.selection === selection && selection.turn === turn && !document.hidden && pause !== undefined) panelTimer = setTimeout(loadSelection, pause);
  delete selection.laterSoon;
}

/** Whether a stop's question asks for its departures after those listed too (#364): right after the first, and every LATER_MS. */
function asksLater(selection, lines, first = false) {
  return selection.type === 'station' && !first && (selection.laterLines !== choiceValue(lines) || !(Date.now() - selection.laterAt < LATER_MS));
}

/**
 * The departures of a stop after those listed, and of each way of its lines
 * after its next (#364), which an answer has every LATER_MS: from the one
 * before it, of the same stop and lines, where this one has none.
 */
function keepLater(selection, data) {
  const before = selection.data;
  const lines = choiceValue(state.lines);
  if (data.later !== undefined) {
    selection.laterAt = Date.now();
    selection.laterLines = lines;
    delete selection.laterSoon;
    // (by the server's clock, when its delays were current: they grey from STALE_S after it, see departureLists)
    data.laterNow = data.now;
  } else if (before?.id === data.id && before.later && selection.laterLines === lines) {
    data.later = before.later;
    data.laterNow = before.laterNow;
    // (those came without realtime data, which there are now: asked for again soon, after this answer, which is the smaller, #462)
    if (givenLive(data) && !givenLive(before)) {
      delete selection.laterAt;
      selection.laterSoon = true;
    }
  } else selection.laterSoon = !selection.data;
  if (data.lines && before?.id === data.id && before.lines) {
    const kept = new Map(before.lines.flatMap((line) => line.ways.map((way) => [`${line.path} ${way.to}`, way.later])));
    for (const line of data.lines) for (const way of line.ways) way.later ??= kept.get(`${line.path} ${way.to}`);
  }
}

/**
 * An answer for the open details, from the server (loadSelection) or as the
 * page was sent with it (select with { answer }): kept, and shown.
 * @param first whether it is their first
 * @param sentAt for the answer the page was sent with, when the server made
 *   it: it is as old as that, as a page the browser kept may be; null for one
 *   that has just come
 * @returns true where it asks for them again at once itself, as for a
 *   favourite's lines
 */
function takeAnswer(selection, data, first, sentAt = null) {
  selection.loaded = true;
  delete selection.busy;
  delete selection.back;
  connected(selection, data);
  if (selection.type === 'station') keepLater(selection, data);
  if (selection.type === 'journeys') data = takeConnections(selection, data);
  // (what was known of a change missed, where the server had no time to look for it, #470)
  if (selection.type === 'connection') data.connection = keepMissed(data.connection, selection.data?.connection);
  if (sentAt !== null) selection.answeredAt = Math.min(selection.answeredAt, sentAt);
  // (the lines of the stop as they were last, until the next answer with them: to be shown at once on the switch; with
  // the time they came, which their view says once the connection is lost, shownAt; the service day they are of,
  // which what they say of it holds for, lineLists, #375; and whether they came with realtime data, shownLive, #462)
  if (selection.type === 'station' && !data.lines && selection.data?.id === data.id && selection.data.lines) {
    data.lines = selection.data.lines;
    data.linesLive = selection.data.linesLive;
    data.linesAt = selection.data.linesAt;
    data.linesDay = selection.data.linesDay;
  } else if (data.lines) {
    data.linesLive = givenLive(data);
    data.linesAt = selection.answeredAt;
    data.linesDay = data.today ? { date: data.today.date, last: data.today.last } : null;
  }
  selection.data = data;
  // (one that is kept, as it is now)
  if (sentAt === null && selection.type === 'connection' && isSaved(saved, data.path)) keepSaved((kept) => refreshed(kept, data.path, savedItem(data)));
  delete selection.fromNow;
  // (the start of a list from an arrival, which moves only earlier: asked for with it from now on, #428)
  if (selection.arrival && data.arrival?.start) selection.arrival.since = data.arrival.start;
  // (of the lines chosen when they were asked for: see renderStation)
  selection.linesShown = choiceValue(state.lines);
  if (data.directions) {
    delete selection.directionsAnew;
    // (and the sheet to choose them in, opened before they came, with them)
    const waited = choiceDialog.open && !stopDirections();
    state.directions = { id: data.id, list: data.directions };
    if (waited) renderChoice();
  }
  if (data.route) selection.route = data.route;
  // (where a line runs, and the further stops of a board, which the page was not sent with: the map on them as they come,
  // see placeSent)
  if (selection.fitOnAnswer && (selection.type !== 'line' || 'route' in data)) {
    selection.fitOnAnswer = false;
    if (selection.type === 'line') fitLine(data);
    else if (state.board !== null) showBoardStops(data);
  }
  if (first && selection.type === 'station') {
    // (a favourite opens with the lines chosen for it, where the address does not ask for others: asked for again then)
    const kept = selection.linesAsked || state.lines.length ? null : favourites.stops.find((stop) => sameStop(stop, data));
    // (the answer the page was sent with, of all its lines, is shown as it came, and the favourite's lines are chosen once their
    // answer has come: loadSelection; without a connection the page shows what it came with)
    if (kept?.lines !== undefined && sentAt !== null) selection.linesWanted = readChoice(choiceValue(kept.lines));
    const again = kept?.lines !== undefined && sentAt === null;
    if (again) state.lines = readChoice(choiceValue(kept.lines));
    showAddress(data.path, stopTitle(data.name, data.town), selection.from, null, arrivalStep(selection));
    shareable(true, true);
    // (a board keeps the stop it shows in the middle of the map, or all of its stops in view, unless the address of a display
    // says where the map is; once the map is there: placeSent)
    if (state.board !== null && !selection.kept && !selection.unplaced) showBoardStops(data);
    if (again) {
      // (and in the sheet to choose them in, where it is open)
      if (choiceDialog.open) renderChoice();
      // (in the address as well, which showAddress leaves where it is that of the stop already)
      if (!state.display) history.replaceState(history.state, '', `${location.pathname}${boardQuery(location.search, state.board, state.extra, state.lines, whenHere())}`);
      loadSelection();
      return true;
    }
  }
  if (first && selection.type === 'line') {
    // (from now on asked for by the place the server has for it)
    selection.line = { ...selection.line, at: data.at };
    // (opened from a trip, in the direction that trip goes)
    if (data.way !== undefined) selection.way = data.way;
    showAddress(data.path, lineTitle(data), selection.from, selection.fromStop);
    shareable(true);
  }
  if (first && selection.type === 'trip') {
    showAddress(data.address, tripTitle(data), selection.from, selection.fromStop);
    shareable(true);
  }
  if (selection.type === 'connection') Object.assign(selection, { start: data.from, goal: data.to });
  if (first && ofJourney(selection)) {
    showAddress(data.path, detailsTitle({ ...selection, data }), selection.from);
    shareable(true, canBeBoard(selection.type));
    // (that they are from where the visitor is, for Back, Forward and a reload: the address, which is shared, has the stop)
    const { mine, ...step } = history.state ?? {};
    if (here() === data.path && (mine || false) !== (selection.mine || false)) history.replaceState(selection.mine ? { ...step, mine: selection.mine } : step, '', location.href);
  }
  // (and with each answer the times of now in the title, which is shared with the address)
  if (!first && selection.type === 'connection' && here() === selection.path) document.title = withPlainMarks(detailsTitle({ ...selection, data }));
  // (and with the step of the history, for Back, Forward and a reload: never in the address, #428)
  if (selection.type === 'station' && (selection.arrival || selection.near) && here() === data.path) history.replaceState({ ...withoutArrival(history.state), ...arrivalStep(selection) }, '', location.href);
  selection.path ??= here();
  writeWhen(selection);
  showSelection(first);
  draw();
  remember(selection);
  if (selection.whence) askWhence(selection);
  return false;
}

/** What a rider has set for connections, as the server takes it: the minutes to change, the walking pace, the longest walk, and the kinds of transport left out where there are any. */
const setNow = () => ({ change: state.change, pace: state.pace, walk: state.walk, ...(leftOut().length ? { without: leftOut().join() } : {}) });

/** The settings that connections are asked for with, as they are now, and the time they are for. */
const askedWithNow = (selection = state.selection) => [...Object.values(setNow()), whenWritten(selection.when ?? null)].filter(Boolean).join(' ');

/** Connections that have just come, each with when: what a board shows of them is asked for again after LATER_MS (boardNeeds). */
function taken(data) {
  for (const one of [...data.connections, ...(data.also ?? [])]) one.got = Date.now();
  return data;
}

/**
 * Connections as they came, with the later ones shown before after them
 * (mergeConnections), and earlier ones before them, unless those were asked
 * for with other settings; with what they were asked for (`when`, #470), null
 * for now, and the moment from which one sets off for them (`since`), where a
 * rider has chosen that and has not asked for earlier ones.
 */
function takeConnections(selection, data) {
  const asked = askedWithNow(selection);
  const kept = selection.askedWith === asked ? selection.data : null;
  Object.assign(selection, { start: data.from, goal: data.to, askedWith: asked });
  // (nor those shown before, from where the visitor is, for ones they could reach at another pace, or with a longer walk: fromHere)
  if (!kept) Object.assign(selection, { seen: new Set(), here: null, filled: 0 });
  // (it has answered again: that it was asked too much for the later or the earlier ones is no longer so)
  Object.assign(selection, { laterBusy: false, earlierBusy: false });
  selection.boardFilled = 0;
  const merged = mergeConnections(kept, taken(data));
  const when = selection.when ?? null;
  return { ...merged, when, since: when?.kind === 'leave' && !merged.widened ? when.at : null };
}

/**
 * More connections for the open list, as `end` says at which end of it (one
 * of the two below): as many answers as it takes for the list to have a new
 * one, as from where the visitor is all of an answer may begin with too long
 * a walk (fromPlace).
 * @param end { loading, busy, next, add }: the names of what the selection
 *   keeps of it, the time to ask for more, null where there are none, as a
 *   part of the question, and how they are added to the list
 * @param most how many answers to ask for at the most
 * @param drawn what is to be done around the drawing of the list, which it is given
 * @returns the new ones the list has, by connectionKey, or null where the list is not open any more, or not for these
 */
async function loadMore({ loading, busy, next, add }, most, drawn) {
  const selection = state.selection;
  if (selection?.type !== 'journeys' || !selection.data || !next(selection.data) || selection[loading]) return null;
  const { askedWith } = selection;
  selection[loading] = true;
  selection[busy] = false;
  showSelection();
  const listed = () => connectionsShown(fromHere(selection), now()).map(connectionKey);
  let open;
  let more;
  let fresh = [];
  for (let times = 1; ; times++) {
    const res = await askServer(selectionUrl({ ...selection, ...next(selection.data) })).catch(() => null);
    more = res?.ok ? await res.json().catch(() => null) : null;
    selection[loading] = false;
    open = state.selection === selection && !selection.left;
    // (for settings the list is not for any more: the button is there for its own)
    if (selection.askedWith !== askedWith) {
      if (open) showSelection();
      return null;
    }
    // (too many questions: said beside the button, which asks again)
    selection[busy] = res?.status === 503;
    if (!more) break;
    const had = new Set(listed());
    selection.data = add(selection.data, taken(more));
    fresh = listed().filter((key) => !had.has(key));
    if (fresh.length || !open || !next(selection.data) || times === most || !placeOf(selection)) break;
    selection[loading] = true;
  }
  if (!open) return null;
  drawn(fresh, showSelection);
  if (selection[busy]) say(t('journeys.busy'));
  // (no answer: whether the connection is lost, the list's own question tells)
  else if (!more) loadSelection();
  return more ? fresh : null;
}

/** The next connections after those listed (#430); by the keyboard, the focus goes to the first of them. */
async function loadLaterConnections(byKeyboard, most = FILLED) {
  const more = await loadMore({ loading: 'loadingLater', busy: 'laterBusy', next: ({ later }) => (later ? { since: later } : null), add: appendConnections }, most, ([first], draw) => {
    if (byKeyboard && first) focusNext = `journey ${first}`;
    draw();
  });
  if (byKeyboard && more) showFocused(document.activeElement);
}

/**
 * The connections before those listed (#470). The list stays where it is and
 * then goes on to the last of them, right above those it had (showNewest);
 * by the keyboard, the focus goes to that one, or where none came and the
 * button is gone, to the first of the list.
 */
async function loadEarlierConnections(byKeyboard) {
  const before = ({ earlier }) => (earlier > now() ? { before: earlier } : null);
  await loadMore({ loading: 'loadingEarlier', busy: 'earlierBusy', next: before, add: prependConnections }, FILLED, (fresh, draw) => {
    const { selection } = state;
    const key = fresh.at(-1) ?? (before(selection.data) ? null : connectionsShown(fromHere(selection), now()).map(connectionKey)[0]);
    if (byKeyboard && key) focusNext = `journey ${key}`;
    showNewest(draw);
  });
}

/** Draws a list that has more connections before its first ones: these stay where they are, and then move on to the foot of the list, with the new ones above them. */
function showNewest(draw) {
  const row = (key) => (key ? panelBody.querySelector(`[data-journey="${CSS.escape(key)}"]`) : null);
  const first = panelBody.querySelector('[data-journey]');
  const [key, top] = [first?.dataset.journey, first?.getBoundingClientRect().top];
  draw();
  const same = row(key);
  if (!same) return;
  panelBody.scrollTop += same.getBoundingClientRect().top - top;
  const by = same.getBoundingClientRect().bottom - panelBody.getBoundingClientRect().bottom;
  if (by < 0 && panelBody.querySelector('[data-journey]').dataset.journey !== key) panelBody.scrollTo({ top: panelBody.scrollTop + by, behavior: calmMotion() ? 'auto' : 'smooth' });
}

/** Whether these details are the connections between two stops, or one of them (#430). */
function ofJourney(selection) {
  return selection?.type === 'journeys' || selection?.type === 'connection';
}

// How far from the stop their connections are asked from the visitor may be for them to start where they are, in metres, and
// how many times as far on foot as it was when it was found to be the nearest: they walk about, and their position trembles.
const OWN_REACH_M = 1500;
const OWN_REACH = 1.5;

/**
 * Where the visitor is, for connections from there (`mine`): while their
 * position is shown and near the stop the server is asked from. Of an open
 * connection whose first ride has left, where they set off. Else null: they
 * are connections from that stop, as their address has them.
 */
function placeOf(selection) {
  if (!selection?.mine || selection.start?.lat === undefined) return null;
  const { type, data, start } = selection;
  if (type === 'connection' && data && underWay(data.connection, now())) return selection.place ?? null;
  const { position } = state;
  // (a rough position, as the one of the network in a tunnel, says less of where they are than the last good one)
  if (position?.accuracy > VAGUE_M) return selection.place ?? null;
  const apart = position ? metres(position.lat, position.lon, start.lat, start.lon) : Infinity;
  selection.place = apart <= OWN_REACH_M || estimated(apart) <= OWN_REACH * selection.mine ? position : null;
  return selection.place;
}

/** The connections of an answer with the walk from where the screen hangs (HOME); asked for with each frame of the map. */
let homeward = { data: null, shown: null };
function fromHomeOnce(data) {
  if (homeward.data !== data) homeward = { data, shown: fromHome(data, HOME, state.walk) };
  return homeward.shown;
}

/** The answer of these details as they show it: from where the visitor is, where it is from there (placeOf), with the walk from their place (fromPlace); on a wall with the walk from there. */
function fromHere(selection) {
  const { data } = selection;
  if (HOME && data && selection.type === 'journeys') return fromHomeOnce(data);
  const place = placeOf(selection);
  if (!place) return data;
  const { pace, walk } = state;
  const { here, seen } = selection;
  // (a connection that begins with a longer walk than they want is shown only once no later ones are looked for, fillUp, or none can be had)
  // (one for when one has to be there, or of the last ones of a night, is not filled with later ones, #470)
  const settled = endsThere(data) || !data.later || ((selection.filled >= FILLED || Boolean(selection.laterBusy || selection.failing)) && !selection.loadingLater);
  // (what they can still reach changes with the minute, and as one leaves: GONE_S after it; for a time to come it is what one who sets off then can)
  const at = Math.floor(now() / GONE_S);
  // (asked for with each frame of the map)
  if (here?.data !== data || here.place !== place || here.pace !== pace || here.walk !== walk || here.settled !== settled || here.at !== at) {
    const walkTo = footWalks?.to(place, walksAsked(data), reachOf(WALKS.at(-1), pace)) ?? undefined;
    selection.here = { data, place, pace, walk, settled, at, shown: { ...fromPlace(data, place, { pace, walk, now: Math.max(now(), data.since ?? 0), mine: Number(selection.mine), walkTo, seen, settled }), seen } };
  }
  return selection.here.shown;
}

/** Whether a list is about the ones at its end: for when one has to be there, or the last ones of a night (#470). */
const endsThere = ({ when }) => Boolean(when) && when.kind !== 'leave';

/** What of these details changes as the visitor moves: how long they walk to each first ride and to the destination, whether they do, and what is said of the nearest stop. */
function ownWalks(selection) {
  const { place, walk, farther, connection, connections = [connection] } = fromHere(selection);
  return JSON.stringify([Boolean(place), walk?.minutes, farther, connections.map(({ legs }) => (legs[0].own ? legs[0].minutes : 0))]);
}

const FEW = 3; // fewer connections than these left to reach are too few to choose from
const FILLED = 4; // how often a list gets later ones by itself, and how many answers with them a tap on the button asks for at the most

/** From where the visitor is the next connections may leave before they are there: where few are left, the later ones as well; for when one has to be there, or the last ones of a night, where none is left. */
function fillUp(selection, shown) {
  if (!shown.place || !shown.later || selection.loadingLater || selection.laterBusy || selection.failing || journeysContext().waiting || selection.filled >= FILLED) return;
  if (connectionsShown(shown, now()).filter((connection) => !outOfReach(connection, now())).length >= (endsThere(shown) ? 1 : FEW)) return;
  selection.filled += 1;
  loadLaterConnections(false, 1);
}

/**
 * Opens a connection of the list: at once as the list has it, and once the
 * server has said it, with the platforms, the towns and the kinds of its
 * stops, and its way on the map.
 */
function openConnection(key) {
  const { data } = state.selection;
  // (from where the visitor is it may be one the answer has beside them, fromPlace)
  const connection = [...data.connections, ...(data.also ?? [])].find((one) => connectionKey(one) === key);
  if (!connection) return;
  const { from, to, now: at } = data;
  select('connection', ridesAsked(connection), { start: from, goal: to, mine: state.selection.mine, fit: true, from: sheetName(), answer: { now: at, realtimeAt: connection.noRealtime ? null : data.realtimeAt, from, to, list: data.path, path: connection.path, connection } });
}

/** Opens the trip of a ride of the open connection, with the stop where one gets on chosen. */
function openRide(number) {
  const { connection, rides } = state.selection.data;
  const leg = connection.legs.filter(({ kind }) => kind === 'ride')[number];
  if (!leg) return;
  const on = rides?.[number]?.stops[0];
  select('trip', leg.trip, { fit: 'unseen', from: sheetName(), fromStop: on ? { id: on.station, name: on.name, lat: on.lat, lon: on.lon } : null, hint: { line: leg.line, mode: leg.mode, to: leg.to }, ride: number });
}

/** Opens a stop of the open connection: where one gets off there, with what leaves after that (#428), as from the trip. */
function openStopOfConnection(row) {
  const { station, arrival, focus } = row.dataset;
  const [, trip, call] = /^(.+) (\d+)$/.exec(arrival ?? '') ?? [];
  select('station', station, { from: sheetName(), hint: { name: row.querySelector('.name').title }, ...(trip && !state.display ? { arrival: { trip, call: Number(call) } } : {}), row: focus });
}

/**
 * The connections from now in place of one that has run, or that cannot be
 * kept: the list it was opened from, one step back, or a new one that takes
 * its step.
 */
function connectionsFromNow() {
  const { start, goal, mine, from } = state.selection;
  // (from the list it was opened from, which is there again; the connections kept are no such list, and stay the way back)
  if (from && !fromSaved()) {
    history.back();
    return;
  }
  stepHeld = true;
  select('journeys', null, { start, goal, mine, from });
}

/** The walk to the destination, where one gets there on foot as well, on the map, which the card and the sheet make room for. */
function showWalk() {
  const { place, from, to, walk } = fromHere(state.selection);
  const start = place ?? from;
  roomForCross();
  keepMap();
  fitPoints([start.lat, start.lon, to.lat, to.lon, ...(walk.path ?? [])]);
}

/**
 * The list from now in place of that from a trip's arrival (#428), as a
 * step of the history of its own: Back shows that from the arrival again.
 * The stops close by stay in it. Until it comes, the word that it is on the
 * way, or without a connection that it comes once that is back: what the
 * answer from the arrival lists is not from now.
 */
function departuresFromNow() {
  const selection = state.selection;
  if (!selection?.arrival) return;
  // (the cross goes with the row: the details keep the keyboard, which the first departure gets once they are there)
  if (panel.contains(document.activeElement)) {
    panel.focus({ preventScroll: true });
    focusFirst = true;
  }
  history.pushState({ ...withoutArrival(history.state), near: true }, '', location.href);
  delete selection.arrival;
  selection.near = true;
  selection.fromNow = true;
  showSelection();
  loadSelection();
}

/**
 * What the step of the history keeps of a list of a stop opened from a trip
 * (#428): the arrival it is from, with the start it has, and that the stops
 * close by are in it, which they stay for the visit from the trip.
 */
function arrivalStep({ arrival, near }) {
  return { ...(arrival ? { arrival: { ...arrival } } : {}), ...(arrival || near ? { near: true } : {}) };
}
const withoutArrival = (step) => Object.fromEntries(Object.entries(step ?? {}).filter(([key]) => key !== 'arrival' && key !== 'near'));

/**
 * Shows the details of what is chosen, from what the server said of it last.
 * @param first whether it is shown for the first time
 */
function showSelection(first = false) {
  if (state.selection) passWhen(state.selection);
  const { type, data } = state.selection ?? {};
  if (!data) return;
  // (long without an answer: its delays grey, as the last known, which a screen reader hears once, however the details
  // come to be drawn anew then; see "a connection lost")
  const stage = staleness();
  // (whether delays come in as the details are drawn while they answer: what they keep once they do not, delaysLive)
  if (!heldShown(state.selection)) state.selection.liveAt = delaysLive();
  // (and the delays of connections the server has had no time for since, which is no lost connection)
  const old = busyLong(state.selection);
  if (stage > (state.selection.stage ?? 0) || (old && !state.selection.old)) say(lostSince() ?? '');
  state.selection.stage = stage;
  state.selection.old = old;
  state.selection.drawnAt = now();
  // (whether the note says that the delays shown are not current: drawn anew where that changes, tickTimes)
  state.selection.delaysShown = stage === 1 && showsDelays(state.selection);
  panel.classList.toggle('stale', stage === 1 || old);
  let shown = data;
  if (ofJourney(state.selection)) shown = fromHere(state.selection);
  if (ofJourney(state.selection) && state.selection.mine) {
    state.selection.walksShown = ownWalks(state.selection);
    keepFootpaths(state.selection);
  }
  // (without answers a trip goes on by the page's clock: the stops it has passed, the next; a line's number of vehicles under way is not known)
  if (heldShown(state.selection) && type === 'trip') shown = { ...shown, now: now() };
  if (heldShown(state.selection) && type === 'line') shown = { ...shown, counted: false };
  if (type === 'trip') renderTrip(shown, first);
  else if (type === 'saved') renderSaved(first);
  else if (type === 'journeys') renderJourneys(shown, first);
  else if (type === 'connection') renderConnection(shown, first);
  // (a line the page was sent with is put on the map once the map is there: placeSent)
  else if (type === 'line') renderLine(shown, first && !state.selection.unplaced);
  else renderStation(shown);
  if (type !== 'journeys') lowerSheet();
  askAgain();
}
// When the page gets another size, the notes in the head have other room (fitNotes).
map.on('resize', () => showSelection());

// (what in the lists of the panel can have the keyboard focus, which it gets back once they are built anew: rows, the badges of lines, the vehicles of a line)
const FOCUSED_IN_BODY = 'button.row, a.row, a.to-line, button.line-vehicle';

/**
 * Replaces what the panel shows: its head, which stays, and what scrolls
 * below it. Both are rebuilt with every refresh, so the row or the button of
 * the head that has the keyboard focus gets it back.
 * @param head the nodes of the head
 */
function fillPanel(head, ...nodes) {
  const focused = [...panelBody.querySelectorAll(FOCUSED_IN_BODY)].indexOf(document.activeElement);
  // (a departure or a stop by which it is, where the list has changed since, as when one has left; else by its place)
  // (a stop a trip calls at twice by which call it is as well: data-call)
  const call = document.activeElement?.dataset?.call === undefined ? '' : `[data-call="${document.activeElement.dataset.call}"]`;
  const which = ['trip', 'station'].map((key) => (document.activeElement?.dataset?.[key] ? `[data-${key}="${CSS.escape(document.activeElement.dataset[key])}"]${call}` : null)).find(Boolean);
  const hadFocus = panel.contains(document.activeElement);
  const inHead = [...panelHead.querySelectorAll('button')].indexOf(document.activeElement);
  // (a button of a board by what it does, where its place on the board changes: data-focus)
  const keyed = focusNext ?? (panel.contains(document.activeElement) ? document.activeElement.dataset?.focus : undefined);
  focusNext = null;
  panelHead.replaceChildren(...head);
  showWayBack();
  panelBody.replaceChildren(...nodes);
  mainHeading();
  fitNotes();
  // (the sign a pointer is on was built anew with its row, or is gone)
  if (!saidTip.hidden) {
    const sign = document.elementFromPoint(saidAt.x, saidAt.y)?.closest('.sign[data-said]');
    if (sign) showSaid(sign);
    else hideSaid();
  }
  const again = keyed && [...panel.querySelectorAll('[data-focus]')].find((node) => node.dataset.focus === keyed);
  // (given back where it was, not brought into sight: the list stays where it was scrolled to, see showFocused)
  focusGivenBack = true;
  const same = which && focused >= 0 ? [...panelBody.querySelectorAll(FOCUSED_IN_BODY)].find((node) => node.matches(which)) : null;
  if (again) again.focus({ preventScroll: true });
  else if (same) same.focus({ preventScroll: true });
  else if (focused >= 0) panelBody.querySelectorAll(FOCUSED_IN_BODY)[focused]?.focus({ preventScroll: true });
  else if (inHead >= 0) (panelHead.querySelectorAll('button')[inHead] ?? panel).focus({ preventScroll: true });
  // (the first row, where one was to have it and the details held it meanwhile: not before there is one)
  else if (focusFirst && document.activeElement === panel) panelBody.querySelector(FOCUSED_IN_BODY)?.focus({ preventScroll: true });
  if (focusFirst && document.activeElement !== panel) focusFirst = false;
  // (what had it is gone, with nothing in its place: the details keep it, not the page)
  if (hadFocus && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
  focusGivenBack = false;
  // (gone back by the keyboard: on what the details left were opened by, brought into sight, see showFocused; once the
  // details gone back to are there, whether it is in them or not)
  if (focusBack && state.selection?.data) {
    const by = focusBack();
    focusBack = null;
    if (panel.contains(document.activeElement) || document.activeElement === document.body) by?.focus();
  }
}

// (what is to have the keyboard focus once the panel is filled anew, by its data-focus: see "a board of several stops")
let focusNext = null;
// (whether the first row of the lists is to have it then, which the details hold meanwhile: after the cross of a list
// from an arrival, #428)
let focusFirst = false;
// (what the keyboard is to land on once details gone back to are there: the row or link the details left were opened by;
// not where it has gone elsewhere meanwhile, as into the search)
let focusBack = null;
document.addEventListener('focusin', (event) => {
  // (but not the details themselves, which get it as Back goes, nor what the page gives it back to as they are drawn)
  if (event.target !== panel && !focusGivenBack) focusBack = null;
});

/**
 * What finds the row or link that opens these details in details they were
 * opened from: a departure or a vehicle for a trip, a stop's row for a stop,
 * the line's badge or link for a line (a trip's has no data-line: the line is
 * its own).
 */
function openedBy(selection) {
  if (!selection) return null;
  if (selection.type === 'line') {
    const { name, mode } = selection.line ?? {};
    return () => [...panel.querySelectorAll('.to-line')].find((node) => {
      if (!node.dataset.line) return true;
      const line = JSON.parse(node.dataset.line);
      return line.name === name && line.mode === mode;
    });
  }
  // (from the stop they were opened from by the button for which of the two it is)
  if (selection.type === 'journeys') return () => panelBody.querySelector(`[data-focus="${sameStop(selection.goal, state.selection.data) ? 'whence' : 'where'}"]`);
  // (an open connection by its row in the list; what it opened by that row of it, where a stop may be on two)
  if (selection.type === 'connection' && selection.data) return () => [...panelBody.querySelectorAll('[data-journey]')].find((node) => node.dataset.journey === connectionKey(selection.data.connection)) ?? panelBody.querySelector(`[data-saved="${CSS.escape(selection.path ?? '')}"]`);
  if (selection.row !== undefined || selection.ride !== undefined) return () => panelBody.querySelector(`[data-focus="${selection.row ?? `ride ${selection.ride}`}"]`);
  const id = selection.type === 'trip' ? selection.id : selection.id ?? selection.data?.id;
  if (id === null || id === undefined) return null;
  const call = selection.call === undefined ? '' : `[data-call="${selection.call}"]`;
  return () => panelBody.querySelector(`[data-${selection.type === 'trip' ? 'trip' : 'station'}="${CSS.escape(String(id))}"]${call}`);
}

/**
 * The main heading of the page (#254): the name of what the details are of,
 * while they are open with one, as the server writes the page of its
 * address; else the name of the instance in the header card, which stands
 * there the same either way.
 */
function mainHeading() {
  const own = !panel.hidden && state.board === null && Boolean(panelHead.querySelector('h1'));
  const name = document.querySelector('.title h1, .title .site-name');
  if (!name || (name.tagName === 'H1') !== own) return;
  const swapped = document.createElement(own ? 'div' : 'h1');
  if (own) swapped.className = 'site-name';
  swapped.textContent = name.textContent;
  name.replaceWith(swapped);
}

// What the rows of panel.js open, and its chip of the lines of a stop: they
// say so in their data and their class, as in the page the server sends.
panel.addEventListener('click', (event) => {
  const row = event.target.closest('[data-trip]');
  const toLine = event.target.closest('a.to-line[data-line]');
  const view = event.target.closest('.view-switch [data-view]');
  const way = event.target.closest('.view-switch [data-way]');
  const station = event.target.closest('a.row[data-station]');
  const by = event.target.closest('[data-focus]')?.dataset.focus;
  // (a link to the page of a line or a stop: opened in the details, unless it is to open elsewhere)
  if ((toLine || station) && (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
  if (toLine || station) event.preventDefault();
  const loading = state.selection && !state.selection.loaded && Boolean(state.selection.asking);
  // (what these details open has the way back to them: see "the way back")
  if (row) select('trip', row.dataset.trip, { fit: 'unseen', from: sheetName(), fromStop: leftFrom(tripHint(row.dataset.trip)?.dep, stopOpen()), hint: tripHint(row.dataset.trip) });
  else if (station) select('station', station.dataset.station, { from: sheetName(), hint: { name: station.title } });
  else if (way) showWay(Number(way.dataset.way));
  else if (toLine) {
    const line = JSON.parse(toLine.dataset.line);
    selectLine(line, { from: sheetName(), fromStop: lineLeftFrom(line, state.selection?.data?.lines, stopOpen()) });
  } else if (view) showView(view.dataset.view);
  else if (event.target.closest('.arrival .least, .journey-facts .least')) openTravel(by, event, changeField);
  else if (event.target.closest('.journey-facts .longest')) openTravel(by, event, document.querySelector('[data-walk-choice][aria-pressed="true"]'));
  else if (event.target.closest('.journey-facts .without')) openTravel(by, event, rideChips.get(leftOut()[0]));
  else if (event.target.closest('[data-focus^="whence"]')) openWhence(by);
  else if (event.target.closest('[data-focus^="where"]')) openWhere('goal', startOf(state.selection.data), { by });
  // (its first answer makes the step of the history that the question is to come back to)
  else if (event.target.closest('.ends .end') && loading) return;
  // (the box of a list that is gone, as after Back without a connection: there is nothing to change)
  else if (event.target.closest('.ends') && state.selection?.type !== 'journeys') return;
  else if (event.target.closest('.ends .start')) openWhere('start', state.selection.goal, { by });
  else if (event.target.closest('.ends .goal')) openWhere('goal', state.selection.start, { by });
  else if (event.target.closest('.ends .swap')) swapEnds(event.detail === 0);
  else if (event.target.closest('.ends .tune')) openTravel(by, event);
  else if (event.target.closest('.when-open')) openLeave();
  // (the button goes: the row it was in has the keyboard then)
  else if (event.target.closest('.to-now')) {
    focusNext = 'when';
    setWhen(null);
  }
  else if (event.target.closest('[data-focus="walk"]')) showWalk();
  else if (event.target.closest('[data-ride]')) openRide(Number(event.target.closest('[data-ride]').dataset.ride));
  else if (event.target.closest('.connection [data-call]')) openStopOfConnection(event.target.closest('[data-call]'));
  else if (event.target.closest('[data-unsave]')) takeBackSaved(event.target.closest('[data-unsave]').dataset.unsave);
  else if (event.target.closest('[data-saved]')) openSavedOne(event.target.closest('[data-saved]').dataset.saved);
  else if (event.target.closest('[data-journey]')) openConnection(event.target.closest('[data-journey]').dataset.journey);
  else if (event.target.closest('.later')) loadLaterConnections(event.detail === 0);
  else if (event.target.closest('.earlier')) loadEarlierConnections(event.detail === 0);
  else if (event.target.closest('.from-now')) connectionsFromNow();
  // (the button goes with the next answer: the one that opens what connections are searched with has the keyboard then)
  else if (event.target.closest('[data-focus="all"]')) {
    focusNext = 'tune';
    setWithout([]);
  } else if (event.target.closest('[data-focus="other"]')) openWhere('goal', state.selection.start, { typed: state.selection.goal.name, by });
  else if (event.target.closest('.arrival .clear')) departuresFromNow();
  else if (event.target.closest('.choice-open')) openChoice();
  else if (event.target.closest('.choice-clear')) applyChoice([]);
  else if (event.target.closest('.timetable-key')) {
    // (as the heading at the foot does, and the keyboard on it: then down into the days)
    const heading = panelBody.querySelector('.timetable-head .to-timetable');
    heading?.click();
    heading?.focus({ preventScroll: true });
  }
});

// The hours of a kind of day in the timetable of a line (#289), opened or
// folded by its head: kept for as long as the line is open, as its details
// are drawn anew with every answer. (A toggle does not bubble: caught on its
// way down.)
panel.addEventListener('toggle', (event) => {
  const days = event.target;
  const selection = state.selection;
  if (!days.matches?.('details.days') || selection?.type !== 'line') return;
  selection.hours ??= new Set();
  if (days.open) selection.hours.add(days.dataset.days);
  else selection.hours.delete(days.dataset.days);
  if (days.open && days === openedByHand) showDay(days);
  if (days === openedByHand) openedByHand = null;
}, true);

// A kind of day opened by hand, by a tap or the keyboard on its head (which
// clicks it), not by the details drawn anew: its hours come into view (#316).
let openedByHand = null;
panel.addEventListener('click', (event) => {
  const head = event.target.closest?.('summary.days-head');
  openedByHand = head && !head.parentElement.open ? head.parentElement : null;
}, true);

/**
 * Brings the hours of a kind of day just opened into view, under its head,
 * which stays on top while they pass (style.css): today's at the hour before
 * the one it is now, so that it is the second line; another at its first hour,
 * where its head has gone out of sight, as when the kind of day above it
 * closed. Nothing moves where they are in sight already: the hour it is now
 * and the two after it, or the head.
 */
function showDay(days) {
  // (its hours are laid out by now: the toggle comes after the browser opened it)
  if (!days.isConnected) return;
  const box = panelBody.getBoundingClientRect();
  const head = days.querySelector('summary');
  const now = days.querySelector('.hour-lines > .now');
  let by;
  if (now) {
    const last = now.nextElementSibling?.nextElementSibling ?? now.nextElementSibling ?? now;
    if (now.getBoundingClientRect().top >= box.top + head.offsetHeight && last.getBoundingClientRect().bottom <= box.bottom) return;
    by = (now.previousElementSibling ?? now).getBoundingClientRect().top - box.top - head.offsetHeight;
  } else {
    const at = head.getBoundingClientRect();
    if (at.top >= box.top && at.bottom <= box.bottom) return;
    by = at.top - box.top;
  }
  panelBody.scrollTo({ top: panelBody.scrollTop + by, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

const platformText = (platform) => (platform ? t('stop.platform', { platform }) : '');

// Connections kept (#476)
//
// The connections a visitor keeps with the bookmark of an open one (saved.js)
// are one row at the top of the search (listResults), which opens their list;
// and the next of them is on the header card, from three hours before it
// leaves until it has arrived. The list is no answer of the server's, but in
// the page, and has no address that could be shared: it is at that of the
// map, and its step in the history says what it is, so that Back and a reload
// open it again. What the page knows of them is asked anew: of the one on the
// card each minute, as an open connection is; with the list open of all that
// leave within those hours, and of the others once.

/** Those the page shows: not one whose day is over, which goes from the browser as well (renewSaved); none before it knows what time it is where the area is, nor on a display, where nobody plans. */
const savedShown = () => (state.display || FIXED || !state.areaShown ? [] : keptOn(saved, now(), dayOf));

/** Whether the page is at the step of their list (beginSaved), and there are any; a step whose list is empty by now is one of the map. */
function savedStep() {
  if (!state.areaShown || here() || !history.state?.saved || state.board !== null) return false;
  if (savedShown().length) return true;
  history.replaceState(null, '', new URL(boardQuery(location.search, null), document.baseURI));
  return false;
}

/** Whether the open details were opened from their list, whose name is that of their way back. */
const fromSaved = () => state.selection?.from === t('saved.title');

/** Opens their list. @param addressed at the step of the history it has already */
const openSaved = (addressed = false) => select('saved', null, { addressed });

function beginSaved(selection) {
  Object.assign(selection, { data: { saved: true }, loaded: true, opening: false, path: '', asked: new Set(), back: null });
  if (!selection.addressed) {
    history[stepHeld ? 'replaceState' : 'pushState']({ saved: true }, '', new URL(boardQuery(location.search, null), document.baseURI));
    stepHeld = false;
  }
  servedAt = null;
  document.title = withPlainMarks(`${t('saved.title')} – ${siteName}`);
  holdLast('');
  showSelection(true);
  draw();
  renewSaved();
}

function renderSaved(first) {
  const { scrollTop } = panelBody;
  const lists = savedLists(savedShown(), drawing());
  state.selection.drawn = lists.map(toHtml).join('');
  fillPanel([toDom(panelHeadOf(t('saved.title')))], ...lists.map((node) => toDom(node)));
  panelBody.scrollTop = first ? 0 : scrollTop;
}

/** What the search shows of them, to tell whether that has changed. */
const savedLook = (planned, typed) => (!planned.length ? '' : typed ? planned.map((item) => toHtml(savedFound(item, drawing()))).join('') : toHtml(savedLine(planned, drawing())));
let savedInSearch = ''; // as the search shows them now

/**
 * Brings what the page shows of them in line with what it knows and with the
 * clock: the next one on the card, their list where it is open, and the row
 * of the search. Each only where it says something else than before: a finger
 * may be on it.
 */
function showSaved() {
  const { selection } = state;
  const shown = savedShown();
  const next = $('saved-next');
  const item = onCard(shown, now());
  const node = item && savedNext(item, drawing());
  const html = node ? toHtml(node) : '';
  if (html !== next.dataset.drawn) {
    const focused = next.contains(document.activeElement);
    next.dataset.drawn = html;
    next.hidden = !node;
    next.replaceChildren(...(node ? [toDom(node)] : []));
    if (focused) next.firstChild?.focus({ preventScroll: true });
  }
  if (selection?.type === 'saved' && !selection.left) {
    // (the last one taken back, or the day of all of them over)
    if (!shown.length) closePanel();
    else if (savedLists(shown, drawing()).map(toHtml).join('') !== selection.drawn) showSelection();
  }
  if (searchBox.classList.contains('open') && cardSearch.listed && savedLook(keptFound(cardSearch, []).planned, searchField.value.trim()) !== savedInSearch) {
    const { active } = cardSearch;
    listResults(cardSearch, ...cardSearch.listed);
    setActive(cardSearch, active);
  }
}

/** Takes back one that cannot be opened, as the timetable does not have it, in its row of the list. */
function takeBackSaved(path) {
  const focused = panelBody.contains(document.activeElement);
  keepSaved((kept) => withSaved(kept, { path }, false));
  if (focused && !panel.hidden && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
}

/**
 * Opens one of them, as it was last known, and asks for it as it is now; one
 * the timetable does not have any more as the connections around its time, or
 * from now on where that is past.
 */
function openSavedOne(path) {
  const item = saved.find((one) => one.path === path);
  const { selection } = state;
  // (open already, as from the card beside it)
  if (!item || (selection?.type === 'connection' && selection.path === path && !selection.left)) return;
  const from = selection?.type === 'saved' ? sheetName() : null;
  const { from: start, to: goal, connection, trouble, troubleAt, now: at, realtimeAt } = item;
  if (item.gone) {
    const leaves = connectionLeaves(connection);
    select('journeys', null, { start, goal, when: leaves > now() ? { kind: 'leave', at: leaves } : null, from });
    return;
  }
  const known = trouble ? { trouble: { what: trouble, stop: troubleAt } } : {};
  select('connection', ridesAsked(connection), { start, goal, fit: true, from, answer: { now: at, realtimeAt, from: start, to: goal, path, connection, ...known } });
}

$('saved-next').addEventListener('click', (event) => {
  const next = event.target.closest('[data-saved]');
  if (next) openSavedOne(next.dataset.saved);
});

const savedAsked = new Map(); // when each was asked for last, by its address, in ms
let askingSaved = false;

/** The next of them to be asked anew (see above), or null: each a minute after it was last, the one that is open not beside itself, nor one that has arrived. */
function savedDue() {
  const { selection } = state;
  const at = now();
  const shown = savedShown().filter((item) => stateOf(item, at) !== 'over');
  const ones = selection?.type === 'saved' ? shown.filter((item) => connectionLeaves(item.connection) - at <= SOON_S || !selection.asked.has(item.path)) : [onCard(shown, at)].filter(Boolean);
  return ones.find(({ path }) => Date.now() - (savedAsked.get(path) ?? -Infinity) >= JOURNEYS_REFRESH_MS && !(selection?.type === 'connection' && selection.path === path)) ?? null;
}

/** Asks for those of them that are due, one after the other; and has those go whose day is over. */
async function renewSaved() {
  if (askingSaved || document.hidden || connectionLost() || !state.areaShown || state.display || FIXED) return;
  // (by the clock of the server: that of the phone may be a day off)
  if (state.online && keptOn(saved, now(), dayOf).length < saved.length) keepSaved((kept) => keptOn(kept, now(), dayOf));
  const answerOf = async (url) => {
    const res = await askServer(url);
    return { status: res.status, data: res.ok ? await res.json() : null };
  };
  const ask = {
    connection: (id, start, goal) => answerOf(selectionUrl({ type: 'connection', id, start, goal })),
    address: (path) => answerOf(`api/address?path=${encodeURIComponent(path)}`),
  };
  askingSaved = true;
  try {
    for (let item = savedDue(); item; item = savedDue()) {
      const { path } = item;
      savedAsked.set(path, Date.now());
      try {
        const known = await askedAnew(item, ask);
        if (known) {
          state.selection?.asked?.add(path);
          savedAsked.set(known.path, Date.now());
          keepSaved((kept) => refreshed(kept, path, known));
        }
      } catch (err) {
        // (without a connection: with the map's next answer again)
        savedAsked.delete(path);
        console.warn('kept connection not asked for:', err);
        return;
      }
    }
  } finally {
    askingSaved = false;
  }
}

// The way back. There always is one: the device's Back, through the steps
// showAddress makes. What is opened from other details shows it above its
// name, "‹ Nürnberg Plärrer", named after those details, and takes the same
// step back: a trip from the departures of a stop, a stop from the stops of a
// trip or a line, a line from its badge, a trip from the vehicles of a line.
// Their name is kept with the step (history.state.from), so that it is there
// again after a step forward or a reload. Not on a board, and not on a display.

/**
 * What the details show, by name: a stop's name, a line as a rider says it
 * ("Tram 10": a 10 alone could be a bus as well), a trip's line so and where
 * it goes; null before it has come.
 */
function sheetName() {
  const { type, data, goal } = state.selection ?? {};
  // (also while they load, where another end can be asked for already)
  if (type === 'journeys') return t('journeys.to', { stop: (data?.to ?? goal).name });
  if (!data) return null;
  if (type === 'saved') return t('saved.title');
  const said = (name, mode) => { const words = lineSaid(name, mode); return `${words.charAt(0).toUpperCase()}${words.slice(1)}`; };
  if (type === 'connection') return connectionTimes(fromHere(state.selection));
  if (type === 'trip') return towards(data.to, said(data.line, data.mode));
  return type === 'line' ? said(data.name, data.mode) : data.name ?? null;
}

/** When an open connection leaves and arrives, as its heading has it: "13:47 – 14:15". */
const connectionTimes = ({ connection }) => `${formatTime(connectionLeaves(connection))} – ${formatTime(connectionArrives(connection))}`;

/**
 * The stop whose details are open, as a trip or a line opened from them keeps
 * it (fromStop, with the way back in the history: see "the way back"): its
 * stop is chosen, with a ring in their list and on the map, and they open
 * with it in view. Null where no stop is open. What leaves from a stop close
 * by keeps that one instead (leftFrom in panel.js).
 */
function stopOpen() {
  const data = state.selection?.type === 'station' ? state.selection.data : null;
  return data?.lat === undefined ? null : { id: data.id, name: data.name, lat: data.lat, lon: data.lon };
}

/** Puts the way back above the name in the head of the details, where they were opened from others. */
function showWayBack() {
  const from = state.selection?.from;
  const head = panelHead.querySelector('.panel-head');
  if (!from || !head || state.board !== null || state.display) return;
  // (from details that did not load, whose address the page never went to: back to those they were opened from)
  head.prepend(el('button', { type: 'button', class: 'panel-back', 'aria-label': state.selection.type === 'connection' && !fromSaved() ? t('connection.back', { stop: state.selection.goal.name }) : t('panel.back', { name: from }), data: { focus: 'back' }, onclick: (event) => {
    if (state.selection?.left) return;
    // (by the keyboard, Escape too: on what the details left were opened by, once those they go back to are there; fillPanel)
    if (event.detail === 0 && (panel.contains(document.activeElement) || document.activeElement === document.body)) focusBack = openedBy(state.selection);
    if (state.selection?.loaded) history.back();
    else backFromFailed();
  } }, [icon(mdiChevronLeft), el('span', { text: from })]));
}

// A connection lost
//
// Where an answer for the open details does not come (no connection: a
// fetch that fails), what they show stays, as the page has it: its minutes
// count on, and a departure that has left goes (GONE_S, tickTimes). Their head
// says how old what they show is, "Stand 13:37": the time of their own last
// answer, which holds however the connection was lost, while the page looked
// or while it was in the background and asked nothing (#361). It is the first
// of its notes (notesList), and a screen reader hears it once; the card's
// line, which says it for the map, is not read out while they are open
// (#status-said, #382).
// What has not loaded yet says so instead of itself, with the way back and a
// button to try again. The page asks again at once when the browser is online
// again; and as on a train, where the connection comes back for seconds
// between tunnels without the browser noticing, it tries again soon (#365):
// 2, 4 and 8 s after a try began, then every 10 s (RETRY_MS), each try given
// TRY_MS for its answer to begin. The open details try first, the smaller
// question and the one looked at: while no answer comes at all, the map's
// waits for theirs, and follows any answer of theirs at once, an error too
// (detailsFirst). With a connection, nothing changes.
//
// While it stays away, the delays shown are the last ones known: grey from
// STALE_S after the last answer, as the note then says, and so for as long as
// it stays away (staleness). On a late train the last delay is a better guess
// than the timetable alone, which the details do not fall back to (#361).
// The card does not say what the head says (markLost). Back, or the way back, goes to what an
// address showed in this visit, as the page holds it (remember, restore);
// where it holds nothing, that address says it will load, and loads once
// the connection is back (addressLost).

/**
 * Whether the connection is known to be lost: the map's last question got no
 * answer. Not before its first has had one either way: the page may have come
 * with what it shows (takeSent) and knows nothing yet.
 */
const connectionLost = () => !state.online && state.polled;

/** An answer for the open details came: `data`. */
function connected(selection, data) {
  selection.answeredAt = now();
  selection.liveAt = realtimeState() === 'live' && givenLive(data);
  // (that it connects is not so any more)
  if (selection.connecting && !selection.failing) say('');
  selection.connecting = false;
  if (!selection.failing) return;
  selection.failing = false;
  delete selection.waysFailed; // (at once, not only after WAYS_AGAIN_MS)
  $('panel-said').textContent = '';
  markLost();
}

/** An answer for the open details did not come. */
function disconnected(selection) {
  const was = selection.failing;
  selection.failing = true;
  selection.connecting = false;
  markLost();
  if (choiceDialog.open && !stopDirections()) renderChoice();
  if (!selection.loaded) {
    // (one the page holds from earlier in this visit, as a trip opened again: that, as Back has it; a stop that the search
    // found, which it opens by its place, by its name at that place: not another of the name nearby, #367)
    const same = ({ board, selection: kept }) => kept.type === selection.type && (selection.id !== null ? kept.id === selection.id
      : selection.type === 'station' && Boolean(selection.at?.name) && board === null && kept.data?.name === selection.at.name
        && metres(kept.data.lat, kept.data.lon, selection.at.lat, selection.at.lon) <= SAME_PLACE_M);
    const held = [...visited].find(([, kept]) => same(kept));
    if (held) {
      const [path, kept] = held;
      restore({ ...kept, selection: { ...kept.selection, from: selection.from, fromStop: selection.fromStop } }, path);
      return;
    }
    // (shown once: a retry that fails again leaves it as it is, its button saying that it tried)
    if (!was) showLoadFailed();
    // (a step of its own, which the address does not have yet, for Back to go to what was open before, the map alone too:
    // not for details the page opened from its address, which has its step already, nor a second one)
    if (!was && !selection.addressed && !stepHeld) {
      history.pushState({ ...(history.state ?? {}) }, '', new URL(location.href));
      stepHeld = true;
    }
  } else if (!was || selection.type === 'trip') showSelection();
  if (!was) say(selection.loaded ? lostSince() : t('panel.loadFailed'));
}

/**
 * Whether the open details show what the page holds, not an answer of now:
 * where the connection is lost, and at a start without one while the page
 * connects (#362). Drawn alike then; only the note tells the two apart.
 */
function heldShown(selection = state.selection) {
  return Boolean(selection?.failing || selection?.connecting);
}

/** How long the open details are without an answer: 0 for a while, 1 from STALE_S on, with their delays grey for as long as it lasts. */
function staleness() {
  const selection = state.selection;
  if (!(selection?.failing || selection?.connecting) || !selection.answeredAt) return 0;
  return now() - shownAt(selection) >= STALE_S ? 1 : 0;
}

/**
 * When what the open details show came: their last answer, not the map's,
 * which may have come later; for "Alle Linien" kept from an earlier answer
 * of the stop (takeAnswer), that one's.
 */
function shownAt(selection) {
  const linesAt = selection.type === 'station' && state.view === 'lines' && state.board === null ? selection.data?.linesAt : undefined;
  return linesAt ? Math.min(selection.answeredAt, linesAt) : selection.answeredAt;
}

/**
 * Whether the open details show a delay, for the note to say that the delays
 * shown are not current only where one is: a departure that has not left (of
 * a stop, of "Alle Linien", of the stops on a board, which says a delay of a
 * minute or more only), a stop of a trip, a vehicle on the stops of a line
 * still on its known way whose delay is drawn, by its flag or its colour.
 */
function showsDelays(selection) {
  const data = selection.data;
  if (!data) return false;
  const known = (delay) => delay !== null && delay !== undefined;
  const at = now();
  if (selection.type === 'trip') return data.stops.some((stop) => known(stop.arrDelay) || known(stop.depDelay));
  if (selection.type === 'connection') return data.connection.legs.some((leg) => leg.kind === 'ride' && (known(leg.from.depDelay) || known(leg.until.arrDelay)));
  if (selection.type === 'journeys') return connectionsShown(fromHere(selection), at).some(({ legs }) => legs.some((leg) => leg.kind === 'ride' && known(leg.from.depDelay)));
  if (selection.type === 'line') {
    const drawn = (delay) => known(delay) && (state.colorBy === 'delay' || (state.flags && Math.round(delay / 60) !== 0));
    // (those of its ways, which its stops draw: a track is [time, place, …], and past its last time the vehicle is not
    // there any more, drawLineVehicles)
    const onTheWay = (v) => !v.track?.length || at <= v.track[v.track.length - 2];
    return (data.ways ?? []).some((way) => (way.vehicles ?? []).some((v) => drawn(v.delay) && onTheWay(v)));
  }
  // (none where other lines are chosen than those held: the list says that they load once the connection is back)
  if (otherLinesHeld()) return false;
  const ahead = (dep) => !dep.cancelled && !leftAlready(dep, at);
  // (as the lists show them: where the connection is lost, with those held for that, #364)
  const held = heldShown(selection);
  if (state.board !== null) {
    const stops = [data, ...state.extra.map((stop) => boardStopData.get(stop.path)?.departures).filter(Boolean)];
    return stops.some((stop) => heldDepartures(stop, at, held, stop.departures?.length || Infinity).departures.some((dep) => ahead(dep) && known(dep.delay) && Math.round(dep.delay / 60) !== 0));
  }
  const departures = state.view === 'lines'
    ? (data.lines ?? []).flatMap((line) => line.ways.map((way) => nextOfWay(way, at, held)).filter(Boolean))
    : heldDepartures(data, at, held, data.departures?.length || Infinity).departures;
  return departures.some((dep) => ahead(dep) && known(dep.delay));
}

/** Whether the open connections are as long without an answer as staleness counts because the server has no time to search, which it does say. */
function busyLong(selection) {
  return Boolean(selection.type === 'journeys' && selection.busy && !heldShown(selection)) && now() - selection.answeredAt >= STALE_S;
}

/**
 * The note that the connection is lost: how old what the details show is
 * (shownAt), and what that means for them: the delays they show not current
 * any more (staleness). Where the page shows what it held at a start without
 * a connection and has not had an answer or a failure yet, that it connects
 * (#362): "offline" only once it could not. And where the server answers, but
 * has no time to search (busyLong), that the delays are not current, without
 * the word "offline" between the two parts. Null while it is none of these.
 */
function lostSince() {
  const selection = state.selection;
  if (selection && busyLong(selection)) {
    const [since, , old] = t('panel.offlineStale', { time: formatWhen(shownAt(selection), now()) }).split(' · ');
    return showsDelays(selection) ? `${since} · ${old}` : null;
  }
  if (!(selection?.failing || selection?.connecting) || !selection.answeredAt) return null;
  // (with the day, where that is another than today: "Stand gestern 13:37", #375)
  const time = formatWhen(shownAt(selection), now());
  const stale = staleness() === 1 && showsDelays(selection);
  if (selection.connecting) return stale ? t('panel.connectingStale', { time }) : t('panel.connecting', { time });
  return stale ? t('panel.offlineStale', { time }) : t('panel.offline', { time });
}

/** What a screen reader hears of the details' connection (#panel-said): written only as it changes, so that it is heard once. */
function say(text) {
  const said = $('panel-said');
  if (said.textContent !== text) said.textContent = text;
}

/**
 * Whether what the open details show was given with realtime data (#462): by
 * their last answer; for "Alle Linien" kept from an earlier answer of the stop
 * (takeAnswer), by that one, as shownAt; on a board by those of all its stops.
 */
function shownLive(selection) {
  const data = selection?.data;
  if (!data) return true;
  if (state.board !== null) return [data, ...state.extra.map((stop) => boardStopData.get(stop.path)?.departures).filter(Boolean)].every(givenLive);
  return selection.type === 'station' && state.view === 'lines' && data.lines ? data.linesLive !== false : givenLive(data);
}

/**
 * Whether delays come in, for what the details show: the map's answers have
 * realtime data, and so had the details' own, as only then a departure
 * without a delay has none reported (#462: the first answers after a pause of
 * the server come without, and the map's have it first). While their answers
 * do not come, as at their last answer, not as the map's realtime data age (a
 * departure without a reported delay keeps its question mark beside those
 * that have one, grey).
 */
function delaysLive() {
  const selection = state.selection;
  return heldShown(selection) && selection.liveAt !== undefined ? selection.liveAt : realtimeState() === 'live' && shownLive(selection);
}

/**
 * Whether the open details are to be asked for again at once: they were given
 * without realtime data, or with old ones, and the map's last answer has
 * current ones (#462). Not where the connection is lost, nor connections
 * that wait for the search of the server to have room, which ask in their own time.
 */
function delaysDue(selection) {
  return Boolean(selection?.data) && !selection.busy && !heldShown(selection) && realtimeState() === 'live' && !givenLive(selection.data);
}

/** Whether the details say that the connection is lost: the folded card does not say it as well then (style.css). */
function markLost(lost = Boolean(state.selection?.failing)) {
  // (where they are hidden, as on a screen on a wall without a board, the card says it: not hidden then)
  document.documentElement.toggleAttribute('data-lost', lost && !panel.hidden && panel.getClientRects().length > 0);
}

/** That details did not load: that they will, once the connection is back, and a button to try at once; below the head what is kept of them (heldRow). */
function lostLoad(head, retry, kept = null) {
  // (a board of connections says it in place of its rows, without a button, as nothing on it is one: the page tries by itself)
  if (head.matches('.board-head')) {
    fillPanel([head], boardMessage(t('panel.loadFailed')), boardCreditsNode());
    return;
  }
  const said = el('p', { class: 'panel-empty lost' }, [el('i', { class: 'dot', 'aria-hidden': 'true' }), el('span', { text: t('panel.loadFailed') })]);
  fillPanel([head], ...(kept ? [kept] : []), said, retryButton(retry));
}

/** The button to try again at once, which says so while it tries: without a connection that is a moment. */
function retryButton(retry) {
  const again = el('button', { type: 'button', class: 'retry', data: { focus: 'retry' }, text: t('panel.retry'), onclick: async () => {
    // (one try at a time: a second would count a visit twice)
    if (again.hasAttribute('aria-busy')) return;
    again.style.minWidth = `${again.offsetWidth}px`;
    again.textContent = t('panel.loading');
    again.setAttribute('aria-busy', 'true');
    await Promise.all([retry(), new Promise((done) => setTimeout(done, 600))]);
    again.textContent = t('panel.retry');
    again.removeAttribute('aria-busy');
  } });
  return again;
}

/** Details that did not load, under what the row they were opened by knew of them, the keyboard to its button. */
function showLoadFailed() {
  lostLoad(failedHead(state.selection), () => state.selection?.asking?.catch(() => {}) ?? loadSelection(true), heldRow(state.selection));
  focusRetry();
}

/** Where the keyboard was in the details or nowhere: on the button to try again. */
function focusRetry() {
  if (document.activeElement === document.body || document.activeElement === panel) panelBody.querySelector('.retry')?.focus({ preventScroll: true });
}

/**
 * The head of details that did not load: what the row they were opened by
 * knew of them (hint), as their head will have it, else nothing but the way
 * back. A trip's badge leads nowhere: its line would not load either.
 */
function failedHead(selection) {
  const { type, hint, line, at, start, goal, failing } = selection;
  if (type === 'journeys' && state.board !== null) return journeysBoardHeadNow({ from: start, to: goal, home: HOME ?? 0 });
  if (type === 'journeys') return toDom(journeysHead({ from: start, to: goal, place: placeOf(selection) }, journeysContext()));
  // (one connection at its address: between which stops, once it is known that it does not come; its times are its heading)
  if (type === 'connection' && failing) return toDom(panelHeadOf(t('journeys.to', { stop: goal.name }), el('p', { class: 'facts', text: t('board.from', { stop: start.name }) })));
  const kind = (mode) => t(`mode.${DRAW_ORDER.includes(mode) ? mode : 'other'}`);
  if (type === 'trip' && hint) return el('div', { class: 'panel-head' }, [el('h1', {}, [badge(hint.line, hint.mode), el('span', { text: towards(hint.to) })])]);
  if (type === 'line' && line) return el('div', { class: 'panel-head' }, [el('h1', {}, [badge(line.name, line.mode), el('span', { text: kind(line.mode) })])]);
  const name = hint?.name ?? at?.name;
  if (type === 'station' && name) return toDom(panelHeadOf(stopHeading(name, hint?.town ?? at?.town ?? null)));
  return el('div', { class: 'panel-head' });
}

let stepHeld = false; // whether the history has a step that stands for details that did not load, until the next address

/**
 * Where a vehicle of the open trip or line is on the map once its known way
 * has ended without a connection: by the stops the page holds, as their list
 * puts it (placeByStops in panel.js), with the last delays known. Null for
 * any other vehicle, once its trip is over, and before it gets to where one
 * gets on a ride of a connection: the stops before that the page does not
 * have.
 */
function openPlace(id, time) {
  const selection = state.selection;
  if (!selection?.data) return null;
  const track = [];
  // (of a ride of a connection, by the stops of it the page holds: from where one gets on to where one gets off)
  const ride = selection.type === 'connection' ? selection.data.rides?.findIndex((one) => one.trip === id) ?? -1 : -1;
  const stops = selection.type === 'trip' && selection.id === id ? selection.data.stops : selection.data.rides?.[ride]?.stops;
  const begins = ride < 0 || selection.data.connection.legs.filter(({ kind }) => kind === 'ride')[ride].from.call === 0;
  if (stops) {
    for (const stop of stops) {
      if (stop.skipped || stop.lat === undefined) continue;
      const arrives = stop.arr + (stop.arrDelay ?? stop.depDelay ?? 0);
      const leaves = Math.max(arrives, stop.dep + (stop.depDelay ?? stop.arrDelay ?? 0));
      track.push([arrives, leaves, stop.lat, stop.lon]);
    }
  } else if (selection.type === 'line') {
    // (its track: a time and the place of a stop of its way, as lineStops in panel.js has it, a branch's beside its line)
    for (const way of selection.data.ways ?? []) {
      const vehicle = way.vehicles?.find((one) => one.id === id);
      if (!vehicle?.track) continue;
      const stopOf = (i) => {
        if (vehicle.branch === null) return way.stops[i];
        const branch = way.branches[vehicle.branch];
        return i < 0 ? way.stops[branch.after] : i >= branch.stops.length ? way.stops[branch.before] : branch.stops[i];
      };
      for (let k = 0; k < vehicle.track.length; k += 2) {
        const stop = stopOf(vehicle.track[k + 1]);
        if (stop?.lat === undefined) continue;
        const last = track.at(-1);
        if (last && last[2] === stop.lat && last[3] === stop.lon) last[1] = vehicle.track[k];
        else track.push([vehicle.track[k], vehicle.track[k], stop.lat, stop.lon]);
      }
      break;
    }
  }
  const place = placeByStops(track, time, begins);
  return place && { ...place, k: -1 };
}

/**
 * What the details of a stop, a line or a board hold of a trip their row
 * opens: its line, kind and where it goes, for its head until it loads; and
 * from a stop the departure itself, from which stop and when that was last
 * heard of, which stay below the head where it does not load (heldRow).
 */
function tripHint(id) {
  const selection = state.selection;
  const data = selection?.data;
  if (selection?.type === 'line') {
    const vehicle = data?.ways?.flatMap((way) => way.vehicles ?? []).find((one) => one.id === id);
    return vehicle ? { line: data.name, mode: data.mode, to: vehicle.to } : null;
  }
  const held = (dep, from, byLine = false) => ({ line: dep.line, mode: dep.mode, to: dep.to, dep, from, byLine, answeredAt: selection?.answeredAt ? shownAt(selection) : null, liveAt: selection?.liveAt });
  for (const [board, from] of [[data, data?.name], ...[...boardStopData.values()].map((stop) => [stop?.departures, stop?.name])]) {
    const dep = board?.departures?.find((one) => one.trip === id);
    if (dep) return held(dep, from);
    for (const line of board?.lines ?? []) {
      const way = line.ways.find((one) => one.departure?.trip === id);
      if (way) return held({ ...way.departure, line: line.name, mode: line.mode }, from, true);
    }
  }
  return null;
}

/**
 * What the row a trip was opened by said of its departure, kept below the
 * head of the trip where it did not load: from which stop, when, its delay
 * and the minutes, as the list has them, which go on counting (tickTimes).
 * By the list's rules for a connection lost: its delay grey after a while;
 * gone once it has left (GONE_S). Null where there is none.
 */
function heldRow(selection) {
  const hint = selection?.type === 'trip' && !selection.loaded ? selection.hint : null;
  if (!hint?.dep || !hint.from) return null;
  const at = now();
  const age = hint.answeredAt ? at - hint.answeredAt : 0;
  const stage = age >= STALE_S ? 1 : 0;
  const dep = { ...hint.dep, to: t('board.from', { stop: hint.from }) };
  if (leftAlready(dep, at)) return null;
  // (one of another day says so only where its row did, in "Alle Linien"; its question mark as the list had it, delaysLive)
  const context = drawing();
  const row = toDom(departureRowOf(dep, false, hint.liveAt === undefined ? context : { ...context, live: hint.liveAt }, Boolean(hint.byLine), true));
  row.classList.toggle('stale', stage === 1);
  return el('div', { class: 'held-row', data: { stage: String(stage) } }, [row]);
}

// What the addresses opened in this visit showed, as the page holds them,
// the last VISITED of them: where the connection is lost, Back goes to them.
const visited = new Map();
const VISITED = HELD;

/**
 * Keeps what the address of the page shows now, with the details' answer:
 * in the page, and in the browser for a start without a connection (held.js;
 * not a board, whose further stops are not held so).
 */
function remember(selection) {
  // (under their own address, where they have one: an answer may come after the address bar has moved on)
  const path = selection.path ?? here();
  if (!path) return;
  visited.delete(path);
  const entry = { selection, view: state.view, lines: state.lines, board: state.board, directions: state.directions };
  visited.set(path, entry);
  if (visited.size > VISITED) visited.delete(visited.keys().next().value);
  // (not a list from a trip's arrival, nor with the stops close by: what the stop shows when it is opened again, #428)
  // (nor connections: where a rider goes is theirs, and of what leaves now nothing is left at another start, #430)
  if (entry.board === null && selection.type !== 'journeys' && !selection.arrival && !selection.near) holdDetails(path, { ...entry, selection: storable(selection) });
  if (state.selection === selection && !selection.left) holdLast(entry.board === null && selection.type !== 'journeys' ? path : '');
}

/**
 * What of details is stored (held.js): what restore() and the questions after
 * it need, not what the page holds of the moment (whether an answer is on its
 * way, what the map is fitted to, which hours of a timetable are open).
 */
function storable({ type, id, path, line, at, way, route, start, goal, data, answeredAt, liveAt, linesShown, linesAsked }) {
  return { type, id, path, line, at, way, route, start, goal, data, answeredAt, liveAt, linesShown, linesAsked };
}

/** Details as stored, as the page holds them: loaded, and their visit counted already. */
const unstored = (entry) => ({ ...entry, board: null, selection: { ...entry.selection, loaded: true, counted: true } });

/**
 * What the page holds of an address that it can show again as it was: not a
 * board (its further stops are not held so), nor a stop whose address asks
 * for other lines than it was asked for with, nor connections for another time.
 */
function heldAt(path) {
  const held = visited.get(path) ?? heldStop([...visited.values()], path);
  if (!held || held.board !== null || readBoard(location.search) !== null) return null;
  const asked = new URLSearchParams(location.search).get('lines') ?? '';
  if (held.selection.type === 'journeys' && !sameWhen(held.selection)) return null;
  return asked === choiceValue(held.lines) ? held : null;
}

/**
 * Of held details (entries as in visited), those of the stop that an address
 * names by its name and place (stopNamedAt), as a favourite's link does: held
 * under the stop's own address, as the server would answer that one with.
 */
function heldStop(entries, path) {
  const stops = entries.filter((entry) => entry?.selection?.type === 'station' && entry.board === null);
  const at = stopNamedAt(path, stops.map((entry) => entry.selection.data ?? {}));
  return at < 0 ? undefined : stops[at];
}

/** Restores held details (heldAt) at an address: under their own, in place of their stop's other one where that is it. */
function restoreHeld(held, path, ...more) {
  const own = held.selection.path ?? path;
  if (own !== path) stepHeld = true;
  restore(held, own, ...more);
}

/** That the details of an address load, under what the page holds of it, where Back waits for the answer about it. */
function showLoadingOf(path) {
  // (the details left are not open any more: no way back of theirs, no heart, board or share for them)
  state.selection = null;
  closeChoice();
  closeLeave();
  clearTimeout(panelTimer);
  shareable(false);
  markLost(false);
  fillPanel([heldHead(path)], el('p', { class: 'panel-empty', text: t('panel.loading') }));
}

/** The head of what an address showed in this visit, as failedHead has it; else an empty one. */
function heldHead(path) {
  const held = visited.get(path)?.selection;
  if (!held?.data) return el('div', { class: 'panel-head' });
  return failedHead({
    ...held,
    failing: true,
    hint: held.type === 'trip' ? { line: held.data.line, mode: held.data.mode, to: held.data.to } : { name: held.data.name, town: held.data.town },
    line: held.type === 'line' ? { name: held.data.name, mode: held.data.mode } : null,
  });
}

/**
 * Shows details again as the page holds them, at their address (where Back
 * has gone, it is there already), and asks for them anew.
 * @param connecting whether it is a start without a connection, whose first
 *   question decides whether there is one (startHeld)
 */
function restore(back, path = here(), lostNow = false, connecting = false) {
  const { type, data } = back.selection;
  state.moves = (state.moves ?? 0) + 1;
  closeChoice();
  closeLeave();
  back.selection.path = path;
  const picked = pickedQuery();
  // (where the connection is known to be lost, what is restored says so at once; else not, whatever it said before; at a
  // start without one, that it connects, until its question has an answer or fails)
  const lost = !connecting && (lostNow || connectionLost() || Boolean(state.selection?.failing));
  back.selection.connecting = connecting;
  // (the way back as the step it is restored at has it; a line's chosen stop shown again)
  if (here() === path) {
    back.selection.from = history.state?.from;
    back.selection.fromStop = history.state?.fromStop;
    back.selection.mine = history.state?.mine;
  }
  delete back.selection.chosenShown;
  delete back.selection.endShown;
  // (left once by Back, see popstate: open again now; and the map is not brought to what comes with the next answer, see placeSent)
  delete back.selection.left;
  delete back.selection.fitOnAnswer;
  state.addressPending = false;
  // (a board, which details in its place close, as opening them does)
  if (state.board !== null) setBoard(null, false);
  state.extra = [];
  // (the keyboard in the details, as when details open: see select)
  if (panelBody.contains(document.activeElement) || panelHead.contains(document.activeElement)) panel.focus({ preventScroll: true });
  state.selection = back.selection;
  keepInSight(state.selection);
  state.selection.failing = lost;
  state.view = back.view;
  state.lines = back.lines;
  if (back.directions) state.directions = back.directions;
  // (a stop or a line from its top, as when it opens; a trip and a connection at the next stop, below)
  const onItsWay = type === 'trip' || type === 'connection';
  if (!onItsWay) panelBody.scrollTop = 0;
  panel.hidden = false;
  showAddress(path, detailsTitle(back.selection), back.selection.from, back.selection.fromStop);
  // (a stop on the map, as opening it puts it: above the sheet)
  // (of connections all their ways, and of one of them all of it, as when they opened: fitList, fitConnection)
  if (type === 'connection') back.selection.fit = true;
  if (type === 'journeys') Object.assign(back.selection, { fit: true, kept: false });
  const place = type === 'station' ? data : {};
  if (place.lat !== undefined) map.easeTo({ center: [place.lon, place.lat], zoom: Math.max(map.getZoom(), SEARCH_ZOOM), offset: stopOffset(), duration: 0 });
  askDraw();
  pickedChanged(picked);
  shareable(true, canBeBoard(type));
  markLost();
  say(lostSince() ?? '');
  // (which open there with an answer)
  showSelection(onItsWay);
  // (both ends where the ways are no longer held)
  if (type === 'journeys' && back.selection.fit) showBoardPlaces([data.from, data.to]);
  loadSelection();
}

/** Back from details that did not load to those they were opened from, as they were: the address never left them. */
function backFromFailed() {
  // (where they have a step of their own, or were opened from their address: Back, which goes to what was before)
  if (stepHeld || state.selection?.addressed) {
    history.back();
    return;
  }
  const back = state.selection?.back;
  // (a board, which opening them closed: opened anew from its address)
  if (!back || back.board !== null) {
    openAddress();
    return;
  }
  // (the list of the connections kept is at the step the page is still at)
  if (back.selection.type === 'saved') {
    openSaved(true);
    return;
  }
  restore(back);
}

// A start without a connection (#362)
//
// Where the network fails, the service worker serves the page it keeps and
// marks it (sw.js), so the page knows that it starts without its answer. What
// it holds for its address (held.js) opens at once, as Back without a
// connection opens it (restore), saying how old it is and that the page
// connects: its own first question decides, its answer taking the place of
// what was held, its failing making the note "offline". The installed
// app, which starts at the map, opens again what was open when it went away,
// if any of it lies ahead, in a step of its own. Where nothing is held, the
// address asks for itself, and says that it loads once the connection is back
// where that fails (addressLost).

/** Whether held details still have something ahead: what a start at the map opens again. */
function stillAhead({ selection: { type, data } }) {
  const at = now();
  if (type === 'trip') return data.stops.some((stop) => stop.arr + (stop.arrDelay ?? stop.depDelay ?? 0) + GONE_S > at);
  if (type === 'connection') return !connectionOver(data.connection, at - GONE_S);
  // (of a stop, those held for while the connection is lost as well, #364)
  if (type === 'station') return heldDepartures(data, at, true).departures.length > 0;
  return true;
}

/**
 * Shows the area as held (held.js, showArea). Held by an older version of the
 * page, it may lack what this one shows: then as before, the map waiting for
 * the server.
 */
function showStoredArea(stored) {
  try {
    showArea(stored.area, null);
    mapHeld = true;
  } catch (err) {
    console.warn('held area not shown:', err);
  }
}

/**
 * Where the map shows no area yet and the server cannot say it, as where the
 * connection fails before it has answered, or the server has no timetable
 * yet: the area as held, so that the map draws its streets meanwhile (#366).
 */
async function showHeldArea() {
  if (state.areaShown) return;
  const stored = await heldArea();
  if (!stored || state.areaShown) return;
  showStoredArea(stored);
  // (the details the page was sent with, on the map as held, as a start without a connection puts them, see startHeld;
  // and again with the server's area, see poll)
  const open = state.selection;
  if (state.sentOpened && open?.unplaced && !open.left && open.path === here()) {
    placeSent(open);
    open.unplaced = true;
  }
}

/** Opens at a start without a connection (KEPT) what the page holds for its address, or at the map what was open last. */
async function startHeld() {
  const stored = await heldArea();
  // (the area as held, until the server says it anew: its times, and the map where it was last with its streets, #366)
  if (stored && !state.areaShown) showStoredArea(stored);
  if (stored && !state.online) state.clockOffset = stored.clockOffset;
  const atMap = !here();
  // (a screen on a wall, at the map, is set up to show the map)
  if (atMap && OPENED_AS_DISPLAY) return;
  if (atMap && savedStep() && !state.selection) {
    openSaved(true);
    return;
  }
  const path = atMap ? await heldLast() : here();
  // (what was opened meanwhile, by a tap or by the map's first answer, stands)
  const passed = () => Boolean(state.selection) || state.addressOpened || here() !== (atMap ? '' : path);
  if (!path || passed()) return;
  // (at the address of a stop by its name and place, as a favourite's link has it, the stop held under its own: heldStop)
  const held = (await heldDetails(path)) ?? (atMap ? null : await heldStopStored(path));
  if (passed()) return;
  // (as Back without a connection takes what is held, heldAt: not for a board, nor for other lines than it was asked with)
  const asked = new URLSearchParams(location.search).get('lines') ?? '';
  const fits = held && readBoard(location.search) === null && (atMap || asked === choiceValue(held.lines ?? []));
  if (fits && (!atMap || stillAhead(held))) {
    state.addressOpened = true;
    const entry = unstored(held);
    const own = entry.selection.path ?? path;
    visited.delete(own);
    visited.set(own, entry);
    // (where the map's own question has failed meanwhile, the connection is known to be lost: said at once)
    const lost = connectionLost();
    restoreHeld(entry, path, lost, !lost);
    // (the map on them, as on details the page was sent with; and again once the area has come with the first answer)
    placeSent(entry.selection);
    entry.selection.unplaced = true;
    state.sentOpened = true;
    return;
  }
  // (nothing held: the address asks for itself, without waiting for the map's first answer, see poll)
  if (atMap) return;
  state.addressOpened = true;
  openAddress(true).then((done) => {
    if (!done) state.addressOpened = false;
  }).catch((err) => {
    console.warn('address not opened:', err);
    state.addressOpened = false;
  });
}

/** Of the details stored (held.js), those of the stop that an address names by its name and place (heldStop), or null. */
async function heldStopStored(path) {
  const named = parseAddress(path);
  if (named?.type !== 'stop' || named.lat === undefined) return null;
  const entries = [];
  for (const { path: one } of await heldPaths()) entries.push(await heldDetails(one));
  return heldStop(entries, path) ?? null;
}

/**
 * Takes the addresses stored in the browser into the page's memory of the
 * visit, behind those of this visit, for Back and Forward without a
 * connection after a reload too (#362). After the start, so as not to hold it up.
 */
async function recallHeld() {
  const stored = [];
  for (const { path } of await heldPaths()) {
    const entry = await heldDetails(path);
    if (entry) stored.push([path, unstored(entry)]);
  }
  const merged = [...stored.filter(([path]) => !visited.has(path)), ...visited].slice(-VISITED);
  visited.clear();
  for (const [path, entry] of merged) visited.set(path, entry);
  // (an address that says it loads once the connection is back, and is held now: open as Back without a connection opens it)
  const path = here();
  if (path && state.addressPending && !state.selection && connectionLost() && heldAt(path)) addressLost(path, state.addressPending.loaded);
}

/**
 * An address the page could not ask about, as on the way back without a
 * connection: what it showed in this visit, as the page holds it, else that
 * it will load, which it does once the connection is back. (A board is
 * opened anew from its address: its further stops are not held so; that of a
 * screen on a wall stays and says it, without a button.)
 * @returns whether the address is open
 */
function addressLost(path, loaded = false) {
  const kept = heldAt(path);
  if (kept) {
    restoreHeld(kept, path, true);
    return true;
  }
  // (to be opened once the connection is back, as the page itself would have: a visit its load counted is not counted again)
  state.addressPending = { loaded };
  // (shown already: a retry that fails again leaves it as it is, its button saying that it tried)
  if (!panel.hidden && panelBody.querySelector(`.retry[data-address="${CSS.escape(path)}"]`)) return true;
  clearTimeout(panelTimer);
  const picked = pickedQuery();
  let board = null;
  if (FIXED) board = boardOfWall(path);
  else {
    if (state.board !== null) setBoard(null, false);
    state.extra = [];
  }
  state.selection = null;
  closeChoice();
  closeLeave();
  panel.hidden = false;
  askDraw();
  pickedChanged(picked);
  shareable(false);
  markLost(true);
  // (not yet known what it is: the page's own title)
  showAddress(path, null);
  if (board === null) {
    lostLoad(heldHead(path), () => openAddress(loaded));
    panelBody.querySelector('.retry').dataset.address = path;
  } else fillPanel([], boardMessage(t('panel.loadFailed')), boardCreditsNode());
  $('panel-said').textContent = t('panel.loadFailed');
  focusRetry();
  return true;
}

/** Opens the address that was to load once the connection is back, as it was to be opened (addressLost). */
function openPending() {
  const { loaded } = state.addressPending;
  state.addressPending = false;
  // (the server without its timetable just then: asked again with the map's next answer, as at the start)
  openAddress(loaded).then((done) => {
    if (!done) state.addressOpened = false;
  });
}

// (the connection back: an address that could not be opened without it, and what failed to load, or stopped being
// answered, at once rather than at its next turn)
addEventListener('online', () => {
  if (state.addressPending) {
    openPending();
    return;
  }
  const selection = state.selection;
  if (selection && (!selection.loaded || selection.failing) && !selection.asking) loadSelection();
});

function badge(line, mode, ...more) {
  return toDom(badgeOf(line, mode, ...more));
}

function delayNode(delay) {
  return toDom(delayNodeOf(delay));
}

/** The sign of a warning (panel.js): before a note that warns, or in a list for what the warnings of a train say. */
function warningSign(said = '') {
  return toDom(warningSignOf(said, drawing()));
}

/** A note is long if it does not stand in the head of the details as it is: its headline does, or how it begins. */
const isLong = (note) => note.text.length > NOTE_CHARS || note.text.includes('\n');

/** The delay of a train in a list, with the sign of a warning where something is wrong with it (panel.js). */
function delayCell(delay, warnings, signed) {
  return toDom(delayCellOf(delay, warnings, signed, drawing()));
}

// What the sign of a warning in a list says is shown at the sign while a
// pointer is on it, in the look of the tooltip of the map. A finger does not
// hover (`hovering`): its tap opens the train, whose first note the warning is.
const saidTip = $('said');
let saidAt = null; // where the pointer was when it came upon the sign: { x, y }
const hideSaid = () => { saidTip.hidden = true; };

function showSaid(sign) {
  saidTip.textContent = sign.dataset.said;
  saidTip.hidden = false;
  const at = sign.getBoundingClientRect();
  const page = document.documentElement;
  // below the sign, or above it where there is no room below; and as far left as it takes to be seen whole
  const x = Math.max(8, Math.min(at.left, page.clientWidth - saidTip.offsetWidth - 8));
  const below = at.bottom + 6;
  const y = below + saidTip.offsetHeight > page.clientHeight - 8 ? at.top - 6 - saidTip.offsetHeight : below;
  saidTip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}


panel.addEventListener('pointerover', (event) => {
  const sign = hovering.matches ? event.target.closest('.sign[data-said]') : null;
  if (!sign) return hideSaid();
  saidAt = { x: event.clientX, y: event.clientY };
  showSaid(sign);
});
panel.addEventListener('pointerleave', hideSaid);

/**
 * The notes in the head of the details: what the page has to say itself, and
 * the notes of the feed. Of those some operators write whole pages, and hang
 * dozens on one trip, while the head does not scroll and what is listed below
 * it must stay in sight. So a long note shows its headline, or its first
 * lines where it has none, on a button that opens it in full (showNotes); and
 * the notes are fitted to the room there is for them (fitNotes). A short
 * one stands there as it is.
 *
 * What warns comes first, with the sign of a warning: the page's own warning,
 * then the notes the feed marks as one. Then what else the page says, then
 * the other notes.
 * @param notes those of the feed: { title, text, severity }, title null where it has none
 * @param own lines of the page's own
 * @param alert a line of the page's own that warns
 */
function notesList(notes, own = [], alert = null) {
  // (the text in a part of its own: that is what a narrow screen cuts where it does not fit)
  const line = (text, name) => el('li', { ...(name ? { class: name } : {}), ...asWritten() }, [el('span', { text })]);
  const warning = (item) => {
    item.classList.add('warning');
    item.querySelector('span').prepend(warningSign());
    return item;
  };
  // (first that the connection is lost, with the dot of the status line in the card: see "a connection lost". Never cut:
  // where it does not fit, it goes on in a second line, broken between its parts only, "Stand 13:37 · offline")
  const lostNote = lostSince();
  // (the dot red only where it is lost)
  const connection = lostNote ? el('li', { class: `connection warning${state.selection.failing ? '' : ' connecting'}` }, [el('span', {}, [
    el('i', { class: 'dot', 'aria-hidden': 'true' }),
    ...lostNote.split(' · ').flatMap((part, i) => [...(i ? ['\u00a0· '] : []), el('span', { class: 'part', text: part })]),
  ])]) : null;
  const first = [...(connection ? [connection] : []), ...(alert ? [warning(line(alert, 'alert'))] : [])];
  const items = own.map((text) => line(text));
  // (the server has them in this order already; the page does not count on it)
  const urgent = notes.filter(warns);
  const ordered = [...urgent, ...notes.filter((note) => !warns(note))];
  const listed = ordered.map((note) => {
    const item = isLong(note) ? el('li', asWritten(), [noteButton(note.title ?? note.text, [note])]) : line(note.text);
    return warns(note) ? warning(item) : item;
  });
  if (!first.length && !items.length && !listed.length) return '';
  const list = el('ul', { class: 'notes' }, [...first, ...listed.slice(0, urgent.length), ...items, ...listed.slice(urgent.length)]);
  notesToFit = { list, items: [...first, ...items], listed, notes: ordered };
  return list;
}

// (what an operator wrote keeps the direction it is written in on a page that reads right to left: a German note reads
// from the left, its end not cut off and its full stop at its end)
function asWritten() {
  return rightToLeft() ? { dir: 'auto' } : {};
}

let notesToFit = null; // the list notesList() made last, until it is in the page: { list, items, listed, notes }

/**
 * Fits the notes in the head to the room there is for them. Only in the page
 * does a note have a size: fillPanel() calls this once the head is there.
 *
 * Of the notes of the feed, those there is no room for are taken out, last
 * ones first, and named by their number instead, on a button that opens
 * them. On a wide screen their room is a share of the height the details have
 * by themselves. On a narrow one, where the details are a sheet, all notes
 * together have NOTES_LINES lines, and each is one line, cut where it does
 * not fit (style.css). A note that is cut becomes a button as well, with its
 * headline if it has one.
 */
function fitNotes() {
  const { list, items, listed, notes } = notesToFit ?? {};
  notesToFit = null;
  if (!list?.isConnected) return;
  const narrow = narrowScreen.matches;
  if (listed.length) {
    const style = getComputedStyle(list);
    const line = parseFloat(style.lineHeight) || 1.4 * parseFloat(style.fontSize);
    const height = (part) => part.getBoundingClientRect().height;
    // (of a sheet's lines the page's own have taken theirs)
    const own = items.reduce((sum, item) => sum + height(item), 0);
    const room = narrow ? NOTES_LINES * line - own : Math.max(NOTES_LINES * line, NOTES_SHARE * viewSize.y);
    let rest = null; // the line that names those taken out
    for (let shown = listed.length - 1; shown > 0 && height(list) - own > room + 1; shown--) {
      listed[shown].remove();
      rest?.remove();
      const text = t('notes.more', { count: notes.length - shown });
      rest = el('li', {}, [noteButton(text, notes.slice(shown), text)]);
      list.append(rest);
    }
  }
  if (!narrow) return;
  /** Makes a button of a line that is cut and not one yet: with the text given, opening the note given. */
  const open = (item, text, note) => {
    const part = item.querySelector(':scope > span');
    if (!part || !item.isConnected || part.scrollWidth <= part.clientWidth) return;
    const button = noteButton(text ?? part.textContent, [note ?? { title: null, text: part.textContent, severity: null }]);
    // (the sign of a warning was in the text that goes)
    if (item.classList.contains('warning')) button.querySelector('span').prepend(warningSign());
    part.replaceWith(button);
  };
  // (but not the one that the connection is lost, which goes on in a second line instead: notesList)
  for (const item of items) if (!item.classList.contains('connection')) open(item);
  listed.forEach((item, i) => open(item, notes[i].title ?? notes[i].text, notes[i]));
}

/**
 * The line below the name of a trip: its kind, and behind it the (i) where
 * the timetable data gives it as another (#358), then the rest.
 * @param listedMode the mode the timetable data gives it, where that is another than the one shown
 */
function tripSub(mode, rest, listedMode) {
  const [kind, ...others] = isolatedEach([mode, ...rest.filter(Boolean)], language);
  const info = listedMode ? kindInfo({ modes: [listedMode], partly: false }, drawing()) : null;
  if (!info) return el('p', { class: 'sub', text: [kind, ...others].join(' · ') });
  const sub = el('p', { class: 'sub' }, [kind, toDom(info), ...others.map((part) => ` · ${part}`)]);
  armKindInfo(sub, { modes: [listedMode], partly: false });
  return sub;
}

/**
 * Shows the (i) behind a kind the timetable data gives as another (#358),
 * which kindInfo (panel.js) sends hidden, and lets it open why: in the
 * dialog of the notes, what the data gives first, then why the page shows a
 * bus, and of a line only some of whose trips it gives so, that too.
 */
function armKindInfo(root, listed) {
  const button = root.querySelector('.kind-info');
  if (!button || !listed) return;
  button.hidden = false;
  const why = [t('kind.because'), listed.partly ? t('kind.partly') : null].filter(Boolean).join(' ');
  button.addEventListener('click', () => showNotes([{ title: `${listedText(listed, { t })}.`, text: why }], t('kind.why'), button));
}

function noteButton(text, notes, heading) {
  return el('button', { type: 'button', class: 'note', 'aria-haspopup': 'dialog', onclick: (event) => showNotes(notes, heading, event.currentTarget) }, [
    el('span', { text }),
    icon(mdiChevronRight),
  ]);
}

// What notes say in full: a dialog like "How it works", in the middle of a
// wide screen and a sheet from the bottom on a narrow one.
const notesDialog = $('notes');
let notesFrom = -1; // which button of the head opened it
closesByClick(notesDialog, $('notes-close'));
// The browser gives the focus back to the button the dialog was opened with.
// That one is gone if the details were refreshed meanwhile: the one in its place gets it then.
notesDialog.addEventListener('close', () => {
  if (!panelHead.contains(document.activeElement)) (panelHead.querySelectorAll('button')[notesFrom] ?? panel).focus({ preventScroll: true });
});

/**
 * Opens the dialog with one note or several.
 * @param heading what the dialog is called; without it, by the headline of its one note
 * @param from the button that opens it
 */
function showNotes(notes, heading, from) {
  const [only] = notes;
  $('notes-title').textContent = heading ?? only.title ?? t('notes.title');
  $('notes-text').replaceChildren(...notes.map((note) => {
    // (the headline of a single note is that of the dialog)
    const parts = [...(note.title !== null && heading ? [el('h3', { text: note.title })] : []), el('p', { text: note.text })];
    if (warns(note)) parts[0].prepend(warningSign());
    return el('div', { class: 'note-full', ...asWritten() }, parts);
  }));
  notesFrom = [...panelHead.querySelectorAll('button')].indexOf(from);
  openOnText(notesDialog);
}

/**
 * Scrolls the details to show a row, and another with it where both fit:
 * the two in the middle together, else the first alone in the middle.
 */
function showRows(row, also = null) {
  const target = row ?? also;
  if (!target) return;
  const box = panelBody.getBoundingClientRect();
  const a = target.getBoundingClientRect();
  const b = row && also && also !== row ? also.getBoundingClientRect() : null;
  const top = b ? Math.min(a.top, b.top) : a.top;
  const bottom = b ? Math.max(a.bottom, b.bottom) : a.bottom;
  const [from, to] = b && bottom - top <= panelBody.clientHeight - 24 ? [top, bottom] : [a.top, a.bottom];
  panelBody.scrollTop += from - box.top - (panelBody.clientHeight - (to - from)) / 2;
}

/**
 * The track of the vehicle of a trip on the line of its stops [time, x, y,
 * …], as the line card's have theirs (lineStops in panel.js): at each stop it
 * calls at from when it arrives to when it leaves, as its delays have it,
 * where its row is laid out; then drawn with the frames.
 */
function placeTripVehicle(trip, vehicle, body, stopRows) {
  const box = body.getBoundingClientRect();
  const track = [];
  trip.stops.forEach((stop, i) => {
    const row = stopRows[i];
    if (stop.skipped || !row) return;
    const rail = row.querySelector('.rail').getBoundingClientRect();
    const r = row.getBoundingClientRect();
    // (counted from the side the list begins at, as a line's tracks are)
    const x = Math.round((rightToLeft() ? box.right - rail.left - rail.width / 2 : rail.left + rail.width / 2 - box.left) * 10) / 10;
    const y = Math.round((r.top + r.height / 2 - box.top) * 10) / 10;
    const arrives = stop.arr + (stop.arrDelay ?? stop.depDelay ?? 0);
    const leaves = Math.max(arrives, stop.dep + (stop.depDelay ?? stop.arrDelay ?? 0));
    track.push(arrives, x, y, leaves, x, y);
    if (row.querySelector('.stop-ring')) vehicle.parentNode.dataset.chosen = `${x},${y}`;
  });
  if (!track.length) return;
  vehicle.dataset.track = track.join(',');
  // (its colour by its delay, where the vehicles are coloured so: that at its next stop)
  const next = trip.stops.find((stop, i) => stopRows[i]?.classList.contains('next'));
  const late = next ? (next.arrDelay ?? next.depDelay) : null;
  if (late !== null && late !== undefined) vehicle.dataset.late = String(late);
  const paper = lineCanvas();
  if (paper) {
    fitLineCanvas(paper);
    drawLineVehicles(paper);
    nextFrame();
  }
}

function renderTrip(trip, scrollToNext) {
  const scrollTop = panelBody.scrollTop;
  const lastIndex = trip.stops.length - 1;
  let nextFound = false;
  let nextRow = null;
  // where it is going from the stop ahead, which may be another place than where it set out for (#225)
  let to = trip.stops[lastIndex].to;
  // the town of a stop whose name does not say it, below the name as in the search (#246)
  const towns = townsAlong(trip.stops);
  const drawn = drawing();
  // (the row of each stop, for where its vehicle is drawn)
  const stopRows = [];
  // (the stop it was opened from, chosen: where it calls there more than once, as round a loop, the first time it is still to come)
  const fromId = state.selection?.fromStop?.id;
  const calls = trip.stops.map((stop, i) => i).filter((i) => fromId !== undefined && trip.stops[i].station === fromId);
  const chosenAt = calls.find((i) => (trip.stops[i].dep + (trip.stops[i].depDelay ?? trip.stops[i].arrDelay ?? 0)) >= trip.now) ?? calls[0] ?? -1;
  let chosenRow = null;

  const rows = trip.stops.map((stop, i) => {
    const isLast = i === lastIndex;
    const planned = isLast ? stop.arr : stop.dep;
    const delay = isLast ? stop.arrDelay : stop.depDelay ?? stop.arrDelay;
    const past = planned + (delay ?? 0) < trip.now;
    const isNext = !past && !nextFound && !stop.skipped;
    if (isNext) {
      nextFound = true;
      to = stop.to;
    }

    const classes = ['row', 'stop'];
    if (past) classes.push('past');
    if (isNext) classes.push('next');
    if (stop.skipped) classes.push('cancelled');
    if (towns[i]) classes.push('in-town');
    // (the stop on the line as the map draws it, its kinds and a favourite's heart; its row as high as its mark needs)
    const favourite = favouriteStop(stop);
    if (!towns[i] && tallMark(stop.modes, trip.mode)) classes.push('tall');
    const chosen = i === chosenAt;
    // (a stop it has not reached yet after the stop it was opened from opens with what leaves there after it arrives, #428:
    // not its first, a stop it skips, nor any of a trip that is cancelled; never on a screen on a wall)
    const fromArrival = !state.display && !trip.cancelled && !stop.skipped && i > 0 && i > chosenAt && stop.arr + (stop.arrDelay ?? stop.depDelay ?? 0) >= trip.now;
    const said = `${stopSaid(stop.modes, trip.mode, favourite, drawn)}${isNext ? `${commaOf(language)}${t('trip.next')}` : ''}${chosen ? `${commaOf(language)}${t('stop.chosen')}` : ''}`;
    const row = el('button', { type: 'button', class: classes.join(' '), data: { station: stop.station, call: i }, onclick: () => select('station', stop.station, { from: sheetName(), hint: { name: stop.name }, call: i, ...(fromArrival ? { arrival: { trip: trip.id, call: i } } : {}) }) }, [
      el('span', { class: 'rail' }, [toDom(stopSign(stop.modes, trip.mode, favourite)), ...(chosen ? [toDom(stopRing(stop.modes, trip.mode, favourite, `ring-${i}`))] : [])]),
      el('span', { class: 'time', text: formatTime(leavesAt({ planned, delay })) }),
      stop.skipped ? el('span') : delaySum(planned, delay),
      nameInTown(stop.name, towns[i], { title: stop.name }),
      ...(said ? [el('span', { class: 'spoken', text: said })] : []),
      el('span', { class: 'platform', text: stop.skipped ? t('stop.skipped') : platformText(stop.platform) }),
    ]);
    stopRows[i] = row;
    if (isNext) nextRow = row;
    if (chosen) chosenRow = row;
    return el('li', {}, [row]);
  });

  const list = el('ul', { class: 'rows' }, rows);
  list.style.setProperty('--badge-color', `var(--mode-${trip.mode})`);
  // The vehicle on the line of its stops, as the line card draws its own
  // (drawLineVehicles): its disc on a stop or halfway between two, moving
  // with the time; no flag, as each row says its delay. Not where it is not
  // under way: cancelled, or past its last stop.
  const moving = !trip.cancelled && nextRow !== null;
  const vehicle = moving ? el('span', { class: 'line-vehicle', 'aria-hidden': 'true', data: { mode: DRAW_ORDER.includes(trip.mode) ? trip.mode : 'other', label: vehicleLabel(trip.line), flag: 'none' } }) : null;
  const body = el('div', { class: 'line-body' }, [list, ...(vehicle ? [el('div', { class: 'line-vehicles' }, [el('canvas', { class: 'line-canvas', 'aria-hidden': 'true' }), vehicle])] : [])]);
  const mode = t(`mode.${DRAW_ORDER.includes(trip.mode) ? trip.mode : 'other'}`);
  // Who provides the realtime data shown leads the notes, which are feed
  // content and stay as they are – where that is another than the operator
  // named in the line below the name. Of its operator's own, that line says
  // "with delay data": once, not twice.
  const othersData = Boolean(trip.realtime && trip.source && trip.source !== trip.agency);
  const source = othersData ? [t('trip.source', { source: trip.source })] : [];
  // The badge leads to the line, whichever way the trip was chosen (#147),
  // with a sign in it: a finger cannot rest on it to find out.
  const line = { name: trip.line, mode: trip.mode, agency: trip.agency, at: trip.lineAt };
  const toLine = el('button', { type: 'button', class: 'to-line', 'aria-label': t('line.open', { line: lineSaid(trip.line, trip.mode) }), title: t('line.open', { line: lineSaid(trip.line, trip.mode) }), onclick: () => selectLine(line, { fromTrip: trip.id, from: sheetName() }) }, [
    badge(trip.line, trip.mode, icon(mdiChevronRight)),
  ]);
  fillPanel(
    [
      el('div', { class: 'panel-head' }, [
        el('h1', {}, [toLine, el('span', { text: towards(to) })]),
        tripSub(mode, [trip.agency, othersData || heldShown() ? null : trip.realtime ? t('trip.realtime') : t('trip.scheduleOnly')], trip.listedMode),
        notesList(trip.notes, source, trip.cancelled ? t('trip.cancelled') : null),
      ]),
    ],
    body,
  );
  if (vehicle) placeTripVehicle(trip, vehicle, body, stopRows);
  // (opened: the stop it was opened from and the next one in view, where both fit, else the chosen one, without one the next,
  // in the middle; the list scrolled alone, as scrollIntoView would scroll the sheet around it as well, and on a phone push
  // its head, the way back and its buttons, out above its top)
  if (scrollToNext) showRows(chosenRow, nextRow);
  else panelBody.scrollTop = scrollTop;
  if (scrollToNext) fitTrip(trip);
}

/**
 * Once, when the trip is opened at its address (#178): the map on where it
 * is, between the stop it left last and the next one; where it is not under
 * way, on all of its run. Opened from a departure or from a vehicle of a line
 * ("unseen"), only to bring a vehicle under way into view, where it is not in
 * view already (#226).
 */
function fitTrip(trip) {
  const selection = state.selection;
  if (!selection?.fit) return;
  const unseen = selection.fit === 'unseen';
  selection.fit = false;
  const lastIndex = trip.stops.length - 1;
  const next = trip.stops.findIndex((stop, i) => (i === lastIndex ? stop.arr + (stop.arrDelay ?? 0) : stop.dep + (stop.depDelay ?? stop.arrDelay ?? 0)) >= trip.now);
  if (unseen && next <= 0) return;
  const points = next > 0 ? [trip.stops[next - 1], trip.stops[next]].flatMap((stop) => [stop.lat, stop.lon]) : trip.path;
  if (points.length < 2 || (unseen && inSight(points))) return;
  fitPoints(points);
}

/**
 * How the map goes to what is to be seen whole, a line or a connection: it
 * glides, but at once where it has no style yet, as at a start without a
 * connection: before it has one it moves no camera that glides.
 */
const glideNow = () => (map.isStyleLoaded() ? {} : { duration: 0 });

/**
 * The map on these places (latitude, longitude, latitude, …), clear of the
 * cards, no closer than LINE_ZOOM: at once, or as glideNow has it.
 */
function fitPoints(points, how = { duration: 0 }) {
  fitMap(boundsOf(points), { padding: clearOfCards(), maxZoom: LINE_ZOOM, ...how });
}

/** The corners of what these places lie in, as MapLibre has them. */
function boundsOf(points) {
  const lats = points.filter((_, i) => i % 2 === 0);
  const lons = points.filter((_, i) => i % 2 === 1);
  return [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
}

/** The zoom fitPoints would show these places at. */
const zoomFor = (points, how) => map.cameraForBounds(boundsOf(points), { bearing: map.getBearing(), ...how })?.zoom ?? 0;

/**
 * Opens the view of a line: its vehicles under way in the panel and, alone, on the map.
 * @param more as for select
 */
function selectLine(line, more = {}) {
  select('line', JSON.stringify([line.name, line.mode, line.agency, line.at ?? null]), { line, ...more });
}

/** Whether all the points (latitude, longitude, latitude, …) lie on the part of the map that the cards leave free, or on the strip of it above a high sheet. */
function inSight(points) {
  // (past the header card or below it: the map may have been put on either, fitClear)
  const { padding, below, strip } = freeMap();
  const rooms = below ? [padding, below] : [strip ?? padding];
  for (let i = 0; i < points.length; i += 2) {
    const { x, y } = map.project([points[i + 1], points[i]]);
    if (!rooms.some((room) => x >= room.left && x <= viewSize.x - room.right && y >= room.top && y <= viewSize.y - room.bottom)) return false;
  }
  return true;
}

/** What of each edge of the map is to stay free, so that the cards do not cover what is shown in between. */
function clearOfCards() {
  return freeMap().padding;
}

const STRIP_PX = 44; // how high what a sheet leaves of the map is to be for a way to be seen whole in it: a finger

/**
 * The padding of clearOfCards, and whether the map it leaves is free of the
 * cards (fits) or it had to give up on that, with the margin it keeps from
 * them and from the edges of the screen, and on a wide one the padding of the
 * map below the header card, where that fits (below); with a height, for a
 * sheet as high as that (roomForCross). Above a sheet that is higher than
 * that leaves room for, the padding of what is left there (strip), which a
 * way can still be seen whole in.
 */
function freeMap(sheetHeight) {
  // (on a phone between the card and the sheet there is room for little more than a vehicle's label as margin)
  const margin = narrowScreen.matches ? 24 : 40;
  const card = $('controls').getBoundingClientRect();
  const details = panel.getBoundingClientRect();
  // On a narrow screen the cards are above and below, else to the left and
  // the right; without details only the one. A sheet just opened is still
  // gliding up as it fills: as high as it may get by itself, as in
  // clearOfSheet.
  // (a board is beside the map, not on it)
  const over = !panel.hidden && state.board === null;
  // (a sheet given a height is on its way there, gliding: where it comes to rest)
  const sized = panel.classList.contains('sized') && parseFloat(panel.style.height);
  const sheetTop = !over ? viewSize.y : sheetHeight !== undefined ? viewSize.y - sheetHeight : sized ? viewSize.y - sized : Math.min(details.top, viewSize.y * (1 - SHEET_MIDDLE));
  // (the side of the details, and of the card across from them: right to left the card is on the right)
  const mirrored = rightToLeft();
  const beside = !over ? margin : (mirrored ? details.right : viewSize.x - details.left) + margin;
  // (the map begins past a board on its left)
  const begins = map.getContainer().getBoundingClientRect().left;
  const pastCard = (mirrored ? viewSize.x - (card.left - begins) : card.right - begins) + margin;
  const fits = (room) => room.left + room.right < 0.8 * viewSize.x && room.top + room.bottom < 0.8 * viewSize.y;
  const padding = narrowScreen.matches
    ? { top: card.bottom + margin, bottom: viewSize.y - sheetTop + margin, left: margin, right: margin }
    : { top: margin, bottom: margin, left: mirrored ? beside : pastCard, right: mirrored ? pastCard : beside };
  const under = { top: card.bottom + margin, bottom: margin, left: mirrored ? beside : margin, right: mirrored ? margin : beside };
  const below = !narrowScreen.matches && fits(under) ? under : null;
  if (fits(padding)) return { padding, fits: true, margin, below };
  // (a map too narrow beside the card, such as beside a board: below the card then)
  if (below) return { padding: below, fits: true, margin, below };
  // (in a window too small for that, better covered in part than not shown)
  const strip = narrowScreen.matches && viewSize.y - padding.top - padding.bottom >= STRIP_PX ? padding : null;
  return { padding: { top: margin, bottom: margin, left: margin, right: margin }, fits: false, margin, below, strip };
}

/**
 * How far from the middle of the map a stop chosen on a narrow screen goes,
 * where the details are about to cover its lower half: above the middle,
 * and clear of the header card where that is taller, as with the colours of
 * the delays on a small phone.
 */
function stopOffset() {
  if (!narrowScreen.matches) return [0, 0];
  const margin = 24;
  const top = $('controls').getBoundingClientRect().bottom + margin;
  const bottom = viewSize.y * (1 - SHEET_MIDDLE) - margin;
  const y = top <= bottom ? Math.min(Math.max(0.38 * viewSize.y, top), bottom) : (top + bottom) / 2;
  return [0, y - viewSize.y / 2];
}

function renderLine(line, first) {
  const scrollTop = panelBody.scrollTop;
  const selection = state.selection;
  selection.ids = new Set(line.vehicles.map((v) => v.id)); // these stand out on the map, see draw()

  // (as the server writes them into the page of the line: panel.js)
  const drawn = drawing();
  // (its stops in one direction, which it shows until another is chosen, with its vehicles along them: #256)
  const way = Math.min(selection.way ?? 0, Math.max(0, (line.ways?.length ?? 1) - 1));
  // (and after them its timetable of the coming days that way, #289, with the hours shown of the days they were opened for)
  const timetableOf = lineTimetable(line.facts, drawn, way, selection.hours ?? new Set(), line.mode) ?? [];
  const head = toDom(lineHead(line, drawn, way));
  armKindInfo(head, line.listed);
  // (it has none of the feed: only that the connection is lost, where it is)
  const notes = notesList([]);
  if (notes) head.append(notes);
  fillPanel([head], ...[...lineStops(line, drawn, way), ...timetableOf].map((node) => toDom(node)));
  // (opened from a stop's details: that stop, chosen, in the middle of the list, once)
  const chosen = selection.fromStop && !selection.chosenShown ? panelBody.querySelector(`.line-stops a.row[data-station="${CSS.escape(selection.fromStop.id)}"]`) : null;
  if (chosen) {
    selection.chosenShown = true;
    showRows(chosen);
  } else panelBody.scrollTop = scrollTop;
  pinTimetable();
  // (its vehicles drawn at once, as high as the list, and with the frames from now on)
  const paper = lineCanvas();
  if (paper) {
    fitLineCanvas(paper);
    drawLineVehicles(paper);
    nextFrame();
  }

  if (first) fitLine(line);
}

/**
 * Once, when the line is chosen: where it runs into view, between the cards,
 * as far as it is in the area (#148); without that, its vehicles.
 */
function fitLine(line) {
  const bounds = state.selection?.route?.bounds;
  const glide = glideNow();
  const show = (box) => bring(() => fitMap(box, { padding: clearOfCards(), maxZoom: LINE_ZOOM, ...glide }));
  if (bounds) show([[bounds[1], bounds[0]], [bounds[3], bounds[2]]]);
  else if (line.vehicles.length) {
    const lats = line.vehicles.map((v) => v.lat);
    const lons = line.vehicles.map((v) => v.lon);
    show([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]]);
  }
}

// The heading of a line's timetable waits at the foot of the details while
// its stops scroll above it (style.css). Pinned there it is the way down:
// marked so, it shows its arrow, and a tap goes to the timetable, where it
// rests above the days. Where the details are too low for it and one of the
// stops beside it with its ring, as at a large zoom or on a phone held
// sideways, it does not wait there: it comes after the stops as any heading,
// and the stops have the room (loose; WCAG 2.4.11, a row with the keyboard is
// not to be under it). A small phone held upright keeps it at the foot.
function pinTimetable() {
  const head = panelBody.querySelector('.timetable-head');
  if (!head) return;
  const row = panelBody.querySelector('.line-stops .row');
  // (at the foot while a hand moves the sheet, as without it; where the sheet comes to rest, the details are measured anew)
  const loose = !panel.classList.contains('dragging') && panelBody.clientHeight - head.offsetHeight < Math.max(row?.offsetHeight ?? 0, 36) + 16;
  head.classList.toggle('loose', loose);
  // (the band of a stop that leads to the connections from it has nothing after it, #430: over the departures while more of them follow)
  const under = head.nextElementSibling ? head.nextElementSibling.getBoundingClientRect().top >= panelBody.getBoundingClientRect().bottom - 1 : panelBody.scrollHeight - panelBody.scrollTop - panelBody.clientHeight > 1;
  head.classList.toggle('pinned', !loose && under);
}
panelBody.addEventListener('scroll', pinTimetable, { passive: true });
new ResizeObserver(pinTimetable).observe(panelBody);

/**
 * Keeps what gets the keyboard focus in the list of the details in sight
 * (WCAG 2.4.11), which the browser by itself does not: clear of the heading
 * of a line's timetable that waits at the foot (pinTimetable), and where the
 * sheet is down to its head alone, with the sheet risen to the middle height.
 */
function showFocused(target) {
  if (!target.isConnected) return;
  const box = panelBody.getBoundingClientRect();
  const pinned = panelBody.querySelector('.timetable-head.pinned');
  const bottom = pinned && !pinned.contains(target) ? pinned.getBoundingClientRect().top : box.bottom;
  const at = target.getBoundingClientRect();
  // (with a little room on the side it came from, as for the ring of the focus)
  if (at.bottom > bottom) panelBody.scrollTop += at.bottom - bottom + 8;
  else if (at.top < box.top) panelBody.scrollTop -= box.top - at.top + 8;
}
/**
 * How high a sheet rises for what in its list gets the keyboard, where the
 * list is too low for it and its ring: clear of the heading of a line's
 * timetable pinned at its foot, at the lowest of its heights that leaves the
 * room, else at the highest; null where there is room already, or no higher
 * height, or the details are no sheet (a wide screen, a board).
 */
function sheetFor(target) {
  if (!narrowScreen.matches || state.board !== null) return null;
  // (the heading as it is now that the browser has scrolled the list for the focus: at the foot or above the days)
  pinTimetable();
  const box = panelBody.getBoundingClientRect();
  const pinned = panelBody.querySelector('.timetable-head.pinned');
  const bottom = pinned && !pinned.contains(target) ? pinned.getBoundingClientRect().top : box.bottom;
  // (with the room showFocused leaves around it, for its ring)
  const lacks = target.offsetHeight + 16 - (bottom - box.top);
  if (lacks <= 0) return null;
  const now = panel.offsetHeight;
  const higher = sheetHeights().filter((height) => height > now + 1);
  return higher.find((height) => height - now >= lacks) ?? higher.at(-1) ?? null;
}
panelBody.addEventListener('focusin', (event) => {
  // (only the keyboard's: a tap focuses what it taps, in sight anyway)
  if (focusGivenBack || !event.target.matches(':focus-visible')) return;
  const height = sheetFor(event.target);
  if (height !== null) {
    restSheet(height);
    // (once it has risen: the way up is a transition of the style sheet)
    setTimeout(() => showFocused(event.target), 240);
  }
  // (after the browser has scrolled it into what it takes for sight, in the same task)
  setTimeout(() => showFocused(event.target));
});
// (the way to the timetable for the keyboard has its ring on the heading at the foot, style.css: that heading in sight)
panelHead.addEventListener('focusin', (event) => {
  const heading = event.target.matches('.timetable-key') ? panelBody.querySelector('.timetable-head') : null;
  if (!heading || focusGivenBack || !event.target.matches(':focus-visible')) return;
  // (on a phone whose sheet is too low for it: risen, as for a row that gets the keyboard, see above)
  const height = sheetFor(heading);
  if (height !== null) {
    restSheet(height);
    setTimeout(() => showFocused(heading), 240);
  }
  showFocused(heading);
});
panelBody.addEventListener('click', (event) => {
  const head = event.target.closest('.timetable-head');
  if (!head?.nextElementSibling) return;
  const top = panelBody.scrollTop + head.nextElementSibling.getBoundingClientRect().top - panelBody.getBoundingClientRect().top - head.offsetHeight;
  panelBody.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
});

/** How many whole minutes until a departure leaves, as the clock goes. */
const minutesUntil = (leaves) => Math.floor(leaves / 60) - Math.floor(now() / 60);

/** How long until a departure leaves (panel.js). */
function untilText(leaves, far) {
  return untilTextOf(leaves, far, drawing());
}

/** A delay beside the time a train leaves or arrives, as a sum with the planned time (panel.js). */
function delaySum(planned, delay) {
  return toDom(delaySumOf(planned, delay, drawing()));
}

/** The minutes until a departure leaves, which count down by themselves between two answers of the server (tickTimes). */
function minutesNode(dep, far) {
  return toDom(minutesNodeOf(dep, far, drawing()));
}

/** Where in a list of departures the next day begins (panel.js). */
function tomorrowAt(departures) {
  return tomorrowAtOf(departures, drawing());
}

let goneDrawn = 0; // when tickTimes() last drew the details anew for a departure that left, in s

/** The minutes in the lists of departures and the clock of a board, as time goes on. */
function tickTimes() {
  if (panel.hidden || state.selection?.type === 'saved') return;
  // (long without an answer: its delays grey, which the note says, and a screen reader hears once: showSelection; and the
  // note anew where the last delay it speaks of has gone, as when a line's vehicles leave its stops; see "a connection
  // lost")
  const stage = staleness();
  if (state.selection?.data && !state.selection.left && (stage !== (state.selection.stage ?? 0) || (stage === 1 && showsDelays(state.selection) !== state.selection.delaysShown))) {
    showSelection();
    return;
  }
  // (a new day since they were drawn, or the end of the service day they say "heute" of: the note names the day, and
  // what a held answer says of its day goes, #375; drawn without a screen reader hearing the note again)
  if (state.selection?.data && !state.selection.left && dayTurned(state.selection, now())) {
    showSelection();
    // (nor kept where it heard it, as an older note than the one shown: emptied, which is not read out)
    if ($('panel-said').textContent !== (lostSince() ?? '')) say('');
    return;
  }
  // (connections say in how many minutes they leave in a sentence as well: drawn anew with the minute, and as one goes, #430,
  // or as those further away take the place of the last one near enough, fromPlace)
  if (state.selection?.type === 'journeys' && state.selection.data && !state.selection.left) {
    const { drawnAt, asking, failing, busy } = state.selection;
    const shown = fromHere(state.selection);
    // (as the last of them goes, what comes then is asked for at once: the next question may be a minute away)
    if (!asking && !failing && !busy && connectionsShown(shown, drawnAt).length && !connectionsShown(shown, now()).length) loadSelection();
    if (Math.floor(now() / 60) !== Math.floor(drawnAt / 60) || connectionsShown(shown, now()).length !== connectionsShown(shown, drawnAt).length || (state.selection.mine && ownWalks(state.selection) !== state.selection.walksShown)) showSelection();
    return;
  }
  // (one of them, open, as well: and what of it has passed)
  if (state.selection?.type === 'connection' && state.selection.data && !state.selection.left) {
    if (Math.floor(now() / 60) !== Math.floor(state.selection.drawnAt / 60)) showSelection();
    return;
  }
  // (one that has left goes: the details drawn anew without it, GONE_S; at most every few seconds, should one stay. By
  // its minutes, or where the rows show the time of day, by the departures held: goneSinceDrawn)
  const at = now();
  if (at - goneDrawn > 5 && state.selection?.data && !state.selection.left && ([...panel.querySelectorAll('.minutes[data-leaves]')].some((node) => Number(node.dataset.leaves) < at - GONE_S) || goneSinceDrawn(at))) {
    goneDrawn = at;
    showSelection();
    return;
  }
  // (the row kept below a trip that did not load: its delay grey after a while, and gone once it has left; see heldRow)
  const held = panel.querySelector('.held-row');
  if (held) {
    const fresh = heldRow(state.selection);
    if (!fresh) held.remove();
    else if (fresh.dataset.stage !== held.dataset.stage) held.replaceWith(fresh);
  }
  const update = (node, text) => {
    if (node.textContent !== text) node.textContent = text;
  };
  for (const node of panel.querySelectorAll('.minutes[data-leaves]')) update(node, untilText(Number(node.dataset.leaves), node.dataset.far));
  const clock = panel.querySelector('.board-clock');
  if (clock) update(clock, formatTime(now()));
}

/**
 * Whether, since the details were drawn, a day began where the area is, or
 * the service day of what they show ended after midnight with its last
 * departure (panel.js dayHolds): either changes what they say of the day.
 */
function dayTurned(selection, at) {
  const drawn = selection.drawnAt ?? at;
  if (dayOf(drawn) !== dayOf(at)) return true;
  const { data } = selection;
  // (a day holds up to its last departure, and is over once that is past: dayHolds)
  const ends = [data.today?.last, data.linesDay?.last, data.facts?.last].filter((last) => last >= drawn);
  return ends.some((last) => last < at);
}

/**
 * Whether a departure the open stop or its board holds has left since the
 * details were last drawn (GONE_S): for the rows that show the time of day,
 * which have no minutes to go by.
 */
function goneSinceDrawn(at) {
  const selection = state.selection;
  if (selection?.type !== 'station' || !selection.data) return false;
  const { data } = selection;
  const drawnAt = selection.drawnAt ?? 0;
  // (where the connection is lost, those held for that as well, which move up as others leave, #364)
  const lost = heldShown(selection);
  const held = [...departuresShown(data, lost), ...(state.board === null ? [] : [...boardStopData.values()].flatMap((stop) => (stop?.departures ? departuresShown(stop.departures, lost) : [])))];
  return held.some((dep) => leavesAt(dep) + GONE_S > drawnAt && leavesAt(dep) + GONE_S <= at);
}

/** Whether, without a connection, other lines are chosen than those the departures held are of (linesShown, as they came). */
function otherLinesHeld() {
  const selection = state.selection;
  return Boolean(selection?.failing) && selection.linesShown !== undefined && selection.linesShown !== choiceValue(state.lines);
}

/**
 * What the list of connections is drawn with, beside what all details are:
 * what it is searched with (setNow) and the time it is for as they are
 * set, and whether the list was asked for with others, or at another pace, and
 * the new one is still to come.
 */
function journeysContext() {
  const { askedWith, busy, loadingLater, laterBusy, loadingEarlier, earlierBusy, ran, when, over, asking } = state.selection ?? {};
  const waiting = askedWith !== undefined && askedWith !== askedWithNow();
  return { ...drawing(), saved: state.display ? null : (path) => isSaved(saved, path), change: state.change, pace: state.pace, walk: state.walk, without: leftOut(), alone: !state.selection?.from, waiting, busy: busy ? (busy <= BUSY_MS.length || asksOn() ? 'again' : 'last') : null, loadingLater, laterBusy, loadingEarlier, earlierBusy, ran, when, over, asking: Boolean(asking) };
}

/** The connections from a stop to another (#430), as panel.js draws them; as they come, a screen reader hears the first of them, or that there are none. */
function renderJourneys(shown, first) {
  const { scrollTop } = panelBody;
  const context = journeysContext();
  if (state.board !== null) renderJourneysBoard(shown, context);
  else {
    // (without a connection, not those for other minutes or another walk than the head says: as other lines of a stop, see renderStation)
    const notYet = context.waiting && context.lost ? [el('p', { class: 'panel-empty', text: t('panel.loadFailed') }), retryButton(() => state.selection?.asking?.catch(() => {}) ?? loadSelection())] : [];
    fillPanel([toDom(journeysHead(shown, context, notesList([])))], ...notYet, ...journeyLists(shown, context).map((node) => toDom(node)));
    panelBody.scrollTop = scrollTop;
    showEnd(state.selection, context);
    showWays(state.selection, connectionsOnMap(state.selection));
  }
  const heard = listHeard();
  const { selection } = state;
  // (nor what the list was before, while that for another time is on its way, nor anything while the window to choose it in, or what it is searched with, is over it)
  const hushed = leaveDialog.open || travelDialog.open || context.waiting;
  if (!hushed && (first || (selection.unheard && heard))) say([...['.ran', '.passed', '.farther'].map((line) => panelHead.querySelector(line)?.textContent), heard].filter(Boolean).join(' '));
  selection.unheard = !heard || (hushed && (first || selection.unheard));
  // (those the visitor could reach from where they are stay, once they were shown, until they have left: connectionsShown)
  if (!shown.place) return;
  for (const connection of connectionsShown(shown, now())) selection.seen.add(connectionKey(connection));
  fillUp(selection, shown);
}

/**
 * What a screen reader hears of the connections as they come: what is said of
 * the time they are for, above them; the first of them, or where the list is
 * about the ones at its end the last of these, and what comes then (#470);
 * that there are none, also where there is the walk to there.
 */
function listHeard() {
  const found = (which) => [...panelBody.querySelectorAll(which)];
  const rows = found(':is(.row.journey, .conn) > .spoken, .rows-end, .conns > .end');
  const end = rows.findIndex((row) => row.matches('.rows-end, .end'));
  return [...found('.list-note'), ...(end > 0 ? rows.slice(end - 1, end + 1) : rows.slice(0, 1)), ...found('.panel-empty.none')].map(({ textContent }) => textContent).join(' ');
}

/**
 * A list for when one has to be there, or of the last ones of a night, is
 * about the ones at its end (#470): as it comes, the sheet rises by as much as
 * it takes to have them all in sight with what is said after them, and where
 * that is not enough the list begins there. Not one the rider has pulled down,
 * nor under the window in which the time is chosen. As a list for anything
 * else comes, the sheet is again as high as it was (lowerSheet). The map goes
 * to the ways again either way, in what the sheet leaves of it (fitList).
 */
function showEnd(selection, { waiting }) {
  if (waiting || leaveDialog.open || travelDialog.open) return;
  const end = panelBody.querySelector('.rows-end');
  if (!end) {
    if (lowerSheet()) selection.fit = true;
    return;
  }
  if (selection.endShown === selection.askedWith) return;
  selection.endShown = selection.askedWith;
  const needs = end.getBoundingClientRect().bottom - panelBody.getBoundingClientRect().top + panelBody.scrollTop + 14;
  let room = panelBody.clientHeight;
  const [, middle, high] = sheetOpen() ? sheetHeights() : [];
  const own = panel.offsetHeight;
  if (needs > room && high > own && (own >= middle - 1 || !panel.classList.contains('sized'))) {
    const height = Math.min(high, Math.ceil(own + needs - room));
    restSheet(height);
    sheetRaised = panel.style.height;
    selection.fit = true;
    room += height - own;
  }
  panelBody.scrollTop = needs - room;
}

/** The sheet as high as it is by itself again, where it was raised for a list that is gone (showEnd) and nobody has moved it since. @returns whether it was */
function lowerSheet() {
  const raised = sheetRaised;
  sheetRaised = null;
  if (raised === null || !sheetOpen() || panel.style.height !== raised || panel.classList.contains('dragging')) return false;
  restNatural(false);
  return true;
}

/**
 * An open connection (#430), as panel.js draws it. Opened under way, as from
 * its address, with the row of its next stop in view; after it has run, it
 * says so, but not where that was while it was open.
 */
function renderConnection(shown, first) {
  const { scrollTop } = panelBody;
  // (which vehicles of its lines are on the way one rides, and when: these stand out on the map, once the server has said so)
  if (shown.vehicles) state.selection.along = shown.vehicles;
  const over = connectionOver(shown.connection, now());
  state.selection.ran ??= over;
  const context = { ...drawing(), change: state.change, ran: state.selection.ran && over, alone: !state.selection.from || fromSaved() };
  fillPanel([toDom(connectionHead(shown, context, notesList([])))], toDom(connectionTimeline(shown, context)));
  if (first && !over && panelBody.querySelector('.row.stop.past')) showRows(panelBody.querySelector('.row.stop:not(.past)'));
  else panelBody.scrollTop = scrollTop;
  if (first && context.ran) say(t('connection.ran'));
  fitConnection(shown);
}

/**
 * Once, when a connection is opened: the map on all of it (wholeWay), as on a
 * line, as soon as the server has said where its rides go.
 */
function fitConnection(data) {
  const { selection } = state;
  if (!selection?.fit || !data.rides) return;
  selection.fit = false;
  fitPoints(wholeWay(data), glideNow());
}

/**
 * The map on the ways of the connections of a list (#438), with both ends and
 * the walks: once the first ways are there after the list or the board is
 * opened, or the board has another size (`fit` of the selection), and later
 * where one that has just come (`fresh`) is out of sight. Not while the edge
 * of the board is dragged (letGo), nor where the rider has the map elsewhere
 * (keepMap).
 */
function fitList(selection, fresh) {
  const { onMap, fit, kept } = selection;
  if (kept || state.board === 100 || (state.board !== null && panel.classList.contains('dragging'))) return;
  if (!onMap.ways.length && (onMap.missing.length || !onMap.walks.length)) return;
  if (!fit && inSight(fresh.flatMap(({ path }) => path))) return;
  selection.fit = false;
  // (what is asked for last wins over following the visitor's position, which would take the map back there)
  if (state.follow) {
    state.follow = false;
    showLocating();
  }
  // (beside a board at once, as large as the map is there now)
  const how = fit && state.board !== null ? { duration: 0 } : glideNow();
  bring(() => {
    onMap.fitting = true;
    fitClear(wholeList(fromHere(selection), onMap), how);
  });
}

/** The rider has put the map where they want it, by hand or by a button for that: it stays there until the list is opened anew. */
function keepMap() {
  brought = null;
  if (state.selection?.type === 'journeys') state.selection.kept = true;
}

// As a result of a search is tapped the keyboard of a phone is still up, and
// some browsers make the page only as high as what it leaves of the screen.
// What the map is brought to then has the size for that low map, and is far
// too small on the whole one, which is there a moment later: it is brought
// there again then, unless the rider has moved it or has opened something
// else meanwhile.
const KEYBOARD_GOES_MS = 2000; // how long after it was brought somewhere the map may still get higher by that
let brought = null;

/** Brings the map to what is to be seen whole: at once, and again as a keyboard gives it the rest of the screen (bringAgain). */
function bring(there) {
  // (it may take a new size on the way, fitClear)
  brought = null;
  there();
  brought = { there, selection: state.selection, height: viewSize.y, until: performance.now() + KEYBOARD_GOES_MS };
}

/** The map has another size: see bring. */
function bringAgain() {
  if (brought && viewSize.y > brought.height && state.selection === brought.selection && performance.now() < brought.until) bring(brought.there);
}
map.on('movestart', (event) => {
  if (event.originalEvent) keepMap();
});

/** The edge of the board has been let go: the map, which has its size now, to the ways. */
function letGo() {
  const { selection } = state;
  if (selection?.type === 'journeys' && selection.onMap && !selection.left) fitList(selection, []);
}

/** The open stop as the start of connections: as the map has it, with its kinds for its ring. */
const startOf = (stop) => ({ id: stop.id, name: stop.name, town: stop.town, lat: stop.lat, lon: stop.lon, modes: openStop(stop).modes });

function renderStation(board) {
  if (state.board !== null) {
    renderBoard(board);
    return;
  }
  const scrollTop = panelBody.scrollTop;
  // (as the server writes them into the page of the stop: panel.js)
  // (its next departures, or all its lines: until they come, a word that they are on the way)
  // (and without a connection, where other lines are chosen than those the departures held are of: not those of the others)
  // (and after the cross of a list from an arrival, until the list from now comes: departuresFromNow)
  const waiting = state.selection?.fromNow || (state.view === 'lines' ? !board.lines : otherLinesHeld());
  const drawn = drawing();
  // (where the connection is lost, that they will come once it is back: see "a connection lost")
  // (without a connection, that they load once it is back, and a button to try at once; quiet: the head says why)
  const notYet = state.selection?.failing
    ? [el('p', { class: 'panel-empty', text: t('panel.loadFailed') }), retryButton(() => state.selection?.asking?.catch(() => {}) ?? loadSelection())]
    : [el('p', { class: 'panel-empty', text: t('panel.loading') })];
  // (from a trip's arrival: with the minutes to change, #428)
  const around = state.selection?.arrival && !FIXED ? { ...drawn, change: state.change } : drawn;
  const listed = waiting ? notYet : (state.view === 'lines' ? lineLists : departureLists)(board, around).map((node) => toDom(node));
  // (what leaves it today, #289: not on a screen on a wall, which shows its departures alone)
  const today = FIXED ? null : stopToday(board.today, drawn);
  // (the ways to the connections to it and from it, #430: at the foot, and for the keyboard right after the head, as that to
  // the timetable of a line, whose ring is on the band; not on a display, where nobody is to choose)
  const band = state.display ? [] : [toDom(whereBand(drawn, board.name))];
  const keys = state.display ? [] : whereKeys(drawn, board.name).map((node) => toDom(node));
  fillPanel([toDom(panelHeadOf(stopHeading(board.name, board.town), today, departuresSub(), ...keys, notesList(board.notes)))], ...listed, ...band);
  pinTimetable();
  panelBody.scrollTop = scrollTop;
  // (the one tip, when there are departures to tap)
  if (state.selection?.tip && board.departures.length) {
    state.selection.tip = false;
    offerTip();
  }
}

// ---------- the time a list of connections is for (#470) ----------

// It is kept with the open list, `when` of the selection as leave.js has it
// (to leave at a time, to be there by one, or the last ones of a night), null
// for now, and in its address (?leave=, ?arrive=, ?last=): for a reload, for
// Back and Forward, and for those the list is shared with. It stays as the
// ends of the list change. A screen on a wall is always from now.

/** What the address of the page asks a list for, as it is written there, or null. */
const whenAsked = () => (FIXED ? null : readWhen(location.search));

/** What the address of these details says that they are for: null for now, and for all but a list of connections. */
const whenIn = (selection) => (selection?.type === 'journeys' ? whenWritten(selection.when ?? null) : null);

/** Whether the address asks for the time these connections are for. One that has passed is now, there and here (passWhen), as is a night whose last one has left. */
function sameWhen(selection) {
  const asked = whenAsked();
  const due = (written) => (isOver(whenOf(written, now()), now()) ? null : written);
  return due(asked) === due(whenIn(selection)) || (!selection.when && asked === whenWritten(selection.over ?? null));
}

/** Whether the page is at the address of these details: not before they have come, nor once they are left. */
const atTheirs = (selection) => Boolean(selection?.path) && !selection.left && selection.path === here();

/** What the address of the page is to say of the time a list is for, as the page writes it anew: as the open list has it; while the page is at another address, as that has it. */
const whenHere = () => (atTheirs(state.selection) ? whenIn(state.selection) : whenAsked());

/** Puts the time these details are for into their address, or takes it out there. */
function writeWhen(selection) {
  if (!atTheirs(selection) || whenAsked() === whenIn(selection)) return;
  if (state.display) writeAddress();
  else history.replaceState(history.state, '', `${location.pathname}${boardQuery(location.search, state.board, state.extra, state.lines, whenHere())}`);
}

/**
 * Where the time chosen for these connections is over by now, or the server
 * has answered that the last one of the night has left, they are from now,
 * and say so (`over`). A list from the time one leaves at goes on with what
 * it has, as what leaves from then on and has not left yet is what leaves
 * from now on; one from the server's answer is from now already. One for when
 * one had to be there, or for a night that is over, is asked for anew. Not
 * while the window is open, where the rider is choosing.
 */
function passWhen(selection) {
  const when = (selection.type === 'journeys' && selection.when) || null;
  if (!when || leaveDialog.open) return;
  const current = selection.askedWith === askedWithNow(selection);
  const gone = current && Boolean(selection.data?.last?.gone);
  if (!gone && !isOver(when, now())) return;
  // (the button for now goes: the row it was in has the keyboard then)
  if (document.activeElement?.classList.contains('to-now')) focusNext = 'when';
  Object.assign(selection, { over: when, when: null, unheard: true });
  if (selection.data) selection.data = { ...selection.data, when: null, since: null };
  if (gone || when.kind === 'leave') {
    if (current) selection.askedWith = askedWithNow(selection);
  } else if (selection.data) {
    // (and an answer still on its way is to what was asked before: askAfresh)
    selection.turn = (selection.turn ?? 0) + 1;
    clearTimeout(panelTimer);
    panelTimer = setTimeout(loadSelection);
  }
  writeWhen(selection);
}

/**
 * The open list for another time, or for now (null): at once in its row and
 * in its address, in the same step of the history, and asked for once the
 * choices pause (askAfresh).
 */
function setWhen(when) {
  const { selection } = state;
  if (selection?.type !== 'journeys' || selection.left || whenIn(selection) === whenWritten(when)) return;
  Object.assign(selection, { when, over: null, ran: null, unheard: true });
  writeWhen(selection);
  panelBody.scrollTop = 0;
  askAfresh();
}

// The window in which it is chosen: a dialog as that of the lines of a stop.
// Every choice in it counts at once, and the list behind it follows.
const leaveDialog = $('leave');
const [leaveNow, leaveFields, leaveDay, leaveDayText, leaveTimeName, leaveTimeField, calendar, leaveTime, leaveShow] = ['leave-now', 'leave-fields', 'leave-day', 'leave-day-text', 'leave-time-name', 'leave-time-field', 'leave-days', 'leave-time', 'leave-show'].map($);
// The buttons of what else a list can be for, and what one begins with where a time is to be chosen.
const leaveKinds = { leave: $('leave-later'), arrive: $('leave-arrive'), last: $('leave-last') };
const firstOf = { leave: firstLeave, arrive: firstArrive };
// The day that is meant for the time in the field: a time that is over today
// is tomorrow's (leaveAt), but one typed digit by digit is so only on the way,
// 01:00 before it is 19:00.
let leaveDayMeant = null;
// The time of day that was chosen before the last connection of a night, which has none: to have it again after that.
let leaveTimeBefore = null;

closesByClick(leaveDialog, $('leave-close'));
leaveDialog.addEventListener('close', () => {
  const { selection } = state;
  unfoldCalendar(false);
  unfoldClock(false);
  if (selection?.type === 'journeys' && !selection.left) {
    askNow();
    // (a screen reader hears the list now, where it has come: renderJourneys)
    showSelection();
  }
  // (as with the filter of a stop: on what opened it, built anew meanwhile)
  if (!panel.contains(document.activeElement)) (panelHead.querySelector('[data-focus="when"]') ?? panel).focus({ preventScroll: true });
});

/** Closes the window, where other details take the place of the list it was opened in; and that with what connections are searched with, unless the settings opened it. */
function closeLeave() {
  if (leaveDialog.open) leaveDialog.close();
  if (travelDialog.open && travelFrom) travelDialog.close();
}

function openLeave() {
  const when = state.selection?.when ?? null;
  leaveDayMeant = when?.at ? dayOf(when.at) : null;
  leaveTimeBefore = null;
  renderLeave();
  leaveDialog.showModal();
}

/** Fills the window with what is set: the last connection of a night has a day alone, the one that night begins on. */
function renderLeave() {
  const when = state.selection?.when ?? null;
  leaveNow.setAttribute('aria-pressed', String(when === null));
  for (const [kind, button] of Object.entries(leaveKinds)) button.setAttribute('aria-pressed', String(when?.kind === kind));
  leaveFields.hidden = when === null;
  leaveShow.hidden = when === null;
  if (when === null) return;
  const ofNight = when.kind === 'last';
  leaveTimeName.hidden = ofNight;
  leaveTimeField.hidden = ofNight;
  if (ofNight) unfoldClock(false);
  leaveDayText.textContent = firstUp(ofNight ? formatNight(when.night, now()) : formatDayNear(when.at, now()) ?? t('facts.todayMark'), language);
  if (!calendar.hidden) renderCalendar();
  if (!ofNight) renderLeaveTime();
}

/**
 * Puts the time that is set into its field: left alone while that is typed
 * into, as the same time put in anew would begin its digits again. Where the
 * screen is touched the field is a button that opens the clock below: which
 * of its own a phone would open, and whether that begins with a dial or with
 * digits, is up to the phone.
 */
function renderLeaveTime() {
  const { at } = state.selection.when;
  const time = localOf(at).slice(-5);
  if (leaveTime.value !== time) leaveTime.value = time;
  leaveTime.hidden = touchScreen.matches;
  leaveTimeOpen.hidden = !touchScreen.matches;
  leaveTimeText.textContent = formatTime(at);
  if (!clock.hidden) renderClock();
}

// The calendar the day is chosen in, folded out under its field: every day of
// the timetable from today on, week after week, also from one month into the
// next. Where there are more weeks than have room they scroll, with the month
// at their top named above them between two arrows; its name opens all months
// in place of the weeks. A day that is grey says why, once it is pressed.
const [monthLine, monthBack, monthName, monthNameText, monthOn, monthSaid, weekdayNames, weekRows, allMonths, whyGrey] = ['leave-months', 'month-back', 'month-name', 'month-name-text', 'month-on', 'month-said', 'leave-weekdays', 'leave-weeks', 'leave-all', 'leave-why'].map($);
let calendarDays = [];
let calendarMonths = [];
let monthShown = 0; // which of them
let greyAsked = null; // the day of the calendar the note is about (explainGrey)
let greyTimer = null;
const GREY_SHOWN = 5000; // ms
const noonOf = (day) => epochOf(`${day}T12:00`);
const monthOf = ({ month }) => noonOf(`${month}-15`);

/** Folds the calendar out, or away. */
function unfoldCalendar(shown) {
  forgetGrey();
  openMonths(false);
  calendar.hidden = !shown;
  leaveDay.setAttribute('aria-expanded', String(shown));
}

/** Fills the calendar, with the day that is set chosen in it. */
function renderCalendar() {
  forgetGrey();
  openMonths(false);
  const { when } = state.selection;
  const ofNight = when.kind === 'last';
  const chosen = ofNight ? when.night : dayOf(when.at);
  const today = (ofNight ? nightOf : dayOf)(now());
  calendarDays = leaveDays(now(), state.validUntil, today);
  // (the one the keyboard begins at: the last where an address asks for one beyond the timetable, the first where the window was left open over midnight)
  const held = calendarDays.findLast((day) => day <= chosen) ?? calendarDays[0];
  const weeks = leaveWeeks(calendarDays, weekStart());
  calendarMonths = leaveMonths(weeks);
  const cell = ({ day, off }) => {
    const number = el('span', { text: String(Number(day.slice(-2))) });
    // (those that only fill the first and the last week: not `disabled`, as a tap on one is answered)
    if (off) return el('button', { type: 'button', role: 'gridcell', tabindex: '-1', 'aria-disabled': 'true', 'aria-label': formatWholeDate(noonOf(day)), data: { grey: day } }, [el('span', { class: 'mark' }, [number])]);
    const begins = day === calendarDays[0] || day.endsWith('-01');
    return el('button', {
      type: 'button', role: 'gridcell', tabindex: day === held ? '0' : '-1', 'aria-selected': String(day === chosen), 'aria-label': formatWholeDate(noonOf(day)), ...(day === today ? { 'aria-current': 'date' } : {}), data: { day },
    }, [el('span', { class: 'mark' }, begins ? [number, el('span', { class: 'month', text: formatMonth(noonOf(day)).replace(/\.$/, '') })] : [number])]);
  };
  // (not for a screen reader, which hears the weekday with every day)
  const weekdays = (letters) => weeks[0].map(({ day }) => el('span', { text: formatWeekday(noonOf(day), letters) }));
  weekdayNames.replaceChildren(...weekdays(false));
  // (some languages have whole words for the short names, wider than a column on a narrow phone)
  if ([...weekdayNames.children].some((name) => name.scrollWidth > name.clientWidth)) weekdayNames.replaceChildren(...weekdays(true));
  weekRows.replaceChildren(...weeks.map((week) => el('div', { role: 'row' }, week.map(cell))));
  monthLine.hidden = !calendarMonths.length;
  weekRows.classList.toggle('more', calendarMonths.length > 0);
  if (calendarMonths.length) showMonth(calendarMonths.findLastIndex(({ week }) => weeks[week][0].day <= held));
}

const weekHeight = () => weekRows.scrollHeight / weekRows.children.length;

/** Brings a month of the calendar to its top. */
function showMonth(which) {
  weekRows.scrollTop = calendarMonths[which].week * weekHeight();
  nameMonth(which);
}

/** Names the month at the top of the calendar, and its arrows after the months they go to: grey where there is none. */
function nameMonth(which) {
  const name = (one) => firstUp(formatMonthYear(monthOf(one)), language);
  monthShown = which;
  monthNameText.textContent = name(calendarMonths[which]);
  for (const [arrow, to] of [[monthBack, which - 1], [monthOn, which + 1]]) {
    // (not `disabled`: the keyboard stays on it as it gets to the last one)
    arrow.setAttribute('aria-disabled', String(!calendarMonths[to]));
    arrow.setAttribute('aria-label', name(calendarMonths[to] ?? calendarMonths[which]));
  }
}

/** Shows all months in place of the weeks, which keep their place and their room beneath them, or the weeks again. */
function openMonths(open) {
  allMonths.hidden = !open;
  calendar.classList.toggle('all', open);
  monthName.setAttribute('aria-expanded', String(open));
  if (!open) return;
  allMonths.replaceChildren(...calendarMonths.map((one, which) => {
    // (the year under the first one, under January, and under the month it is now where a whole year on it comes again)
    const dated = which === 0 || which === 12 || one.month.endsWith('-01');
    return el('button', {
      type: 'button', tabindex: which === monthShown ? '0' : '-1', 'aria-label': firstUp(formatMonthYear(monthOf(one)), language), ...(which === monthShown ? { 'aria-current': 'true' } : {}), data: { month: one.month },
    }, [el('span', { text: firstUp(formatMonthName(monthOf(one)), language) }), ...(dated ? [el('small', { text: one.month.slice(0, 4) })] : [])]);
  }));
}

/** Goes to a month of all of them: the weeks again, with it at their top and its first day in the order of Tab. */
function goToMonth(which) {
  openMonths(false);
  showMonth(which);
  return holdDay(calendarDays.find((day) => day.startsWith(calendarMonths[which].month)));
}

/** Why a day cannot be chosen; null where nothing sure can be said, as of days beyond the year the calendar has at most. */
function whyNot(day) {
  const { validUntil } = state;
  if (day < calendarDays[0]) return t('leave.dayOver');
  if (!validUntil || validUntil > calendarDays.at(-1).replaceAll('-', '')) return null;
  // (in many languages the date ends with a full stop itself)
  return t('leave.until', { day: formatDayDate(noonOf(validUntil.replace(/^(\d{4})(\d\d)/, '$1-$2-'))) }).replace(/\.\.$/, '.');
}

/**
 * Says for a moment why a day cannot be chosen, above the day that was
 * pressed, or that where the keyboard stays, over the others: nothing moves.
 * @param cell the day it is about
 * @param day the one that cannot be chosen
 */
function explainGrey(cell, day) {
  forgetGrey();
  const why = whyNot(day);
  if (why === null) return;
  whyGrey.textContent = why;
  whyGrey.hidden = false;
  const [box, at] = [calendar.getBoundingClientRect(), cell.getBoundingClientRect()];
  const room = box.width - whyGrey.offsetWidth;
  whyGrey.style.left = `${Math.max(6, Math.min(room - 6, at.left - box.left + at.width / 2 - whyGrey.offsetWidth / 2)) - calendar.clientLeft}px`;
  whyGrey.style.top = `${at.top - box.top - whyGrey.offsetHeight - calendar.clientTop}px`;
  cell.setAttribute('aria-describedby', 'leave-why');
  greyAsked = cell;
  greyTimer = setTimeout(forgetGrey, GREY_SHOWN);
}

function forgetGrey() {
  clearTimeout(greyTimer);
  whyGrey.hidden = true;
  greyAsked?.removeAttribute('aria-describedby');
  greyAsked = null;
}

/** Puts a day of the calendar in the order of Tab, in place of the one there: one of them is, that where the keyboard is or goes to. */
function holdDay(day) {
  calendar.querySelector('.weeks [tabindex="0"]').setAttribute('tabindex', '-1');
  const held = calendar.querySelector(`[data-day="${day}"]`);
  held.setAttribute('tabindex', '0');
  return held;
}

/** Something else chosen in the window. */
function chooseWhen(when) {
  setWhen(when);
  renderLeave();
}

/**
 * Another kind of time chosen: one to be there by keeps the time that was
 * chosen to leave at, and the other way round. The last connection is of the
 * night of that time, or tonight's; from there it is that day again, with the
 * time chosen before, or what one begins with.
 */
function chooseKind(kind) {
  const when = state.selection?.when ?? null;
  if (when?.kind === kind) return;
  if (kind === 'last') {
    if (when) leaveTimeBefore = localOf(when.at).slice(-5);
    chooseWhen({ kind, night: nightOf(when?.at ?? now()) });
    return;
  }
  const first = firstOf[kind];
  const time = leaveTimeBefore ?? localOf(first(now())).slice(-5);
  const at = when?.at ?? (when ? leaveOn(dayInNight(when.night, time), time, now(), first) : first(now()));
  // (just before midnight what one begins with is tomorrow's, and what is typed then still today's)
  leaveDayMeant = when ? dayOf(at) : dayOf(now());
  chooseWhen({ kind, at });
}

leaveNow.addEventListener('click', () => {
  setWhen(null);
  leaveDialog.close();
});
for (const [kind, button] of Object.entries(leaveKinds)) button.addEventListener('click', () => chooseKind(kind));
leaveDay.addEventListener('click', () => {
  unfoldClock(false);
  unfoldCalendar(calendar.hidden);
  if (calendar.hidden) return;
  renderCalendar();
  calendar.querySelector('.weeks [tabindex="0"]').focus();
  // (on a low screen the window scrolls: all of the calendar, not that day alone)
  calendar.scrollIntoView({ block: 'nearest' });
});
// (before what the tap itself does: a note goes with any, and what was picked on the clock counts; the click that follows a finger on its dial is that one's own)
leaveDialog.addEventListener('click', (event) => {
  forgetGrey();
  if (!dial.contains(event.target)) handArrived();
}, true);
calendar.addEventListener('click', (event) => {
  const grey = event.target.closest('[data-grey]');
  if (grey) explainGrey(grey, grey.dataset.grey);
  const month = event.target.closest('[data-month]')?.dataset.month;
  if (month) goToMonth(calendarMonths.findIndex((one) => one.month === month)).focus({ preventScroll: true });
  const day = event.target.closest('[data-day]')?.dataset.day;
  if (!day) return;
  leaveDayMeant = day;
  unfoldCalendar(false);
  const { when: { kind, at } } = state.selection;
  chooseWhen(kind === 'last' ? { kind, night: day } : { kind, at: leaveOn(day, localOf(at).slice(-5), now(), firstOf[kind]) });
  leaveDay.focus();
});
calendar.addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const month = event.target.closest('[data-month]');
  if (month) {
    const all = [...allMonths.children];
    const to = monthTowards(all.indexOf(month), event.key, all.length, rightToLeft());
    if (to === null) return;
    event.preventDefault();
    month.setAttribute('tabindex', '-1');
    all[to].setAttribute('tabindex', '0');
    all[to].focus();
    return;
  }
  const from = event.target.closest('[data-day]');
  if (!from) return;
  const day = dayTowards(from.dataset.day, event.key, calendarDays, weekStart(), rightToLeft());
  if (day === null) return;
  event.preventDefault();
  forgetGrey();
  holdDay(day).focus();
  const missing = day === from.dataset.day ? dayMissing(day, event.key, calendarDays, rightToLeft()) : null;
  if (missing) explainGrey(from, missing);
});
monthName.addEventListener('click', () => {
  openMonths(allMonths.hidden);
  if (!allMonths.hidden) allMonths.children[monthShown].focus();
});
for (const [arrow, by] of [[monthBack, -1], [monthOn, 1]]) {
  arrow.addEventListener('click', () => {
    if (!calendarMonths[monthShown + by]) return;
    goToMonth(monthShown + by);
    monthSaid.textContent = monthNameText.textContent;
  });
}
weekRows.addEventListener('scroll', () => {
  forgetGrey();
  // (the week that is mostly at the top)
  const top = Math.ceil(weekRows.scrollTop / weekHeight() - 0.5);
  const which = calendarMonths.findLastIndex(({ week }) => week <= top);
  if (which >= 0 && which !== monthShown) nameMonth(which);
});

// The clock the time is chosen on, folded out under the two fields as the
// calendar is, in place of it: a finger picks the hour on its dial and then
// the minute, or they are typed into the two numbers above it (clock.js).
const [leaveTimeOpen, leaveTimeText, clock, clockHalves, clockType, dial, dialHand, dialNumbers, dialOn] = ['leave-time-open', 'leave-time-text', 'leave-clock', 'clock-halves', 'clock-type', 'clock-dial', 'clock-hand', 'clock-numbers', 'clock-on'].map($);
const clockParts = { hour: { button: $('clock-hour'), typed: $('clock-hour-typed') }, minute: { button: $('clock-minute'), typed: $('clock-minute-typed') } };
const halfButtons = [$('clock-am'), $('clock-pm')];
let clockTime = null; // what it shows, as { hour, minute }: what is set, or what a finger on the dial would pick
let clockPart = 'hour'; // which of the two the dial is for
let clockTyped = false; // whether they are typed, without the dial
let dialNumbered = null; // what its numbers are drawn for (drawDial)
let dialHeld = 0; // which of them is in the order of Tab
let hand = null; // where the hand is drawn, and where it is to be ({ turn, far }, clock.js)
let handTo = null;
let handQuick = false; // whether a finger moves it on
let handFrame = null; // the frame it is drawn in next, while it glides
let handDrawn = null; // when it was drawn last
let handThere = null; // what is to come once it has arrived: that what was picked counts
let dialFinger = null; // the finger on the dial: { id, x, y, moved }
let dialLifted = -Infinity; // when it was lifted (timeStamp)
const FINGER_MOVED = 8; // px

/** Folds the clock out, or away: it begins with the hour, on the dial. */
function unfoldClock(shown) {
  clock.hidden = !shown;
  leaveTimeOpen.setAttribute('aria-expanded', String(shown));
  dialFinger = null;
  clockPart = 'hour';
  stopHand();
  hand = null;
  if (clockTyped) typeClock(false);
}

/** The time that is set, on the clock. */
function renderClock() {
  clockTime = splitTime(localOf(state.selection.when.at).slice(-5));
  drawClock();
}

/** Draws the clock: the two numbers above the dial, the half of the day where it has halves, and the dial of the one it is for. */
function drawClock() {
  const halves = dayHalves();
  for (const [part, { button, typed }] of Object.entries(clockParts)) {
    const text = numberText(part, clockTime[part], halves);
    const name = fieldName(part) ?? t('leave.time');
    button.textContent = text;
    button.setAttribute('aria-label', `${name} ${text}`);
    button.setAttribute('aria-pressed', String(part === clockPart));
    typed.setAttribute('aria-label', name);
    // (not the one that is typed into, as with the time field)
    if (typed !== document.activeElement) typed.value = text;
  }
  clockHalves.hidden = halves === null;
  halfButtons.forEach((button, half) => {
    button.textContent = halves?.[half] ?? '';
    button.setAttribute('aria-pressed', String((clockTime.hour >= 12) === (half === 1)));
  });
  if (!clockTyped) drawDial(halves);
}

/** Where on the dial something stands, for a style: so far around it and from its middle. */
function placeOn({ turn, far }) {
  const angle = turn * 2 * Math.PI;
  return [Math.sin(angle), -Math.cos(angle)].map((side) => `${(50 + 50 * far * side).toFixed(2)}%`);
}

/**
 * Draws the dial: its numbers, each to be pressed for whoever does not point
 * at it, and the hand on the one that is picked. They are made anew only
 * where others take their place, not while the hand moves over them.
 */
function drawDial(halves) {
  const value = clockTime[clockPart];
  const numbers = numbersOn(clockPart, halves, clockTime.hour);
  const numbered = `${clockPart}${numbers[0].value}/${numbers.length}`;
  if (numbered !== dialNumbered) {
    dialNumbered = numbered;
    const drawn = (tag, more) => numbers.map((one) => {
      const node = el(tag, { class: one.inner ? 'inner' : '', text: one.text, ...more(one) });
      [node.style.left, node.style.top] = placeOn(handOn(clockPart, one.value, halves));
      return node;
    });
    dialNumbers.replaceChildren(...drawn('button', (one) => ({ type: 'button', data: { value: one.value } })));
    dialOn.replaceChildren(...drawn('span', () => ({})));
  }
  dialNumbers.setAttribute('aria-label', fieldName(clockPart) ?? t('leave.time'));
  // (the one in the order of Tab: of a minute that does not stand there the one before)
  dialHeld = numbers.findLastIndex((one) => one.value <= value);
  [...dialNumbers.children].forEach((node, k) => {
    node.setAttribute('tabindex', k === dialHeld ? '0' : '-1');
    node.setAttribute('aria-pressed', String(numbers[k].value === value));
  });
  moveHand(handOn(clockPart, value, halves), Boolean(dialFinger?.moved));
}

/** Has the hand glide to another number, sooner there as a finger moves over them (`quick`); as the clock opens, and for whoever wants less motion, it is there at once. */
function moveHand(to, quick = false) {
  handTo = to;
  handQuick = quick;
  if (!hand || calmMotion()) {
    stopHand();
    hand = to;
    drawHand();
  } else if (hand !== to && handFrame === null) {
    handDrawn = null;
    handFrame = requestAnimationFrame(glideHand);
  }
}

function glideHand(time) {
  // (of the first frame it is not known how long it took; one that took long is no leap)
  hand = glided(hand, handTo, Math.min(time - (handDrawn ?? time - 16), 48), handQuick);
  handDrawn = time;
  drawHand();
  handFrame = hand === handTo ? null : requestAnimationFrame(glideHand);
  if (handFrame === null) handArrived();
}

/** What was picked counts now: the hand is there, or something else is pressed meanwhile. */
function handArrived() {
  const then = handThere;
  handThere = null;
  then?.();
}

function stopHand() {
  if (handFrame !== null) cancelAnimationFrame(handFrame);
  handFrame = null;
  handThere = null;
}

/**
 * Draws the hand, and at its end the number it is on: that is a second layer
 * with all of them in the colour they have on the hand's, cut out where it
 * points, so that a hand between two numbers leaves both to be read.
 */
function drawHand() {
  dialHand.style.transform = `rotate(${Number(hand.turn.toFixed(4))}turn) scaleY(${hand.far.toFixed(4)})`;
  dialOn.style.setProperty('--at', placeOn(hand).join(' '));
  // (smaller on the inner ring, as the numbers there are)
  dialOn.style.setProperty('--out', ((hand.far - RINGS.inner) / (RINGS.outer - RINGS.inner)).toFixed(3));
}

/** Has the keyboard, and a screen reader, on the number of the dial that is in the order of Tab. */
function focusDial() {
  dialNumbers.children[dialHeld].focus({ preventScroll: true });
}

/** Another time of day chosen, "18:32", for the day that is meant. */
function chooseTime(time) {
  chooseWhen({ kind: state.selection.when.kind, at: leaveAt(leaveDayMeant, time, now()) });
}

/** Has the numbers typed in place of the dial, or the dial again. */
function typeClock(typed) {
  clockTyped = typed;
  clock.classList.toggle('typed', typed);
  dial.hidden = typed;
  clockType.setAttribute('aria-pressed', String(typed));
  for (const { button, typed: field } of Object.values(clockParts)) {
    button.hidden = typed;
    field.hidden = !typed;
  }
}

function typeInto(field) {
  field.focus();
  field.select();
}

/** What a finger on the dial is on: every minute, once it is moved. */
function followFinger({ clientX, clientY }) {
  const box = dial.getBoundingClientRect();
  const [x, y] = [((clientX - box.left) / box.width) * 2 - 1, ((clientY - box.top) / box.height) * 2 - 1];
  const value = pickedAt(x, y, clockPart, dayHalves(), clockTime.hour, dialFinger.moved);
  if (value === null || value === clockTime[clockPart]) return;
  clockTime = { ...clockTime, [clockPart]: value };
  drawClock();
}

/**
 * The number of the dial that is picked counts, once the hand is there: the
 * list is asked for and drawn anew for it, which the hand would stand still
 * for. After an hour the dial is for the minutes.
 */
function pickNumber() {
  handThere = () => {
    if (clockPart === 'hour') clockPart = 'minute';
    chooseTime(joinTime(clockTime));
    focusDial();
  };
  if (handFrame === null) handArrived();
}

leaveTimeOpen.addEventListener('click', () => {
  const shown = clock.hidden;
  unfoldCalendar(false);
  unfoldClock(shown);
  if (!shown) return;
  renderClock();
  focusDial();
  clock.scrollIntoView({ block: 'nearest' });
});
for (const [part, { button, typed }] of Object.entries(clockParts)) {
  button.addEventListener('click', () => {
    clockPart = part;
    drawClock();
  });
  typed.addEventListener('input', () => {
    const digits = digitsOf(typed.value);
    if (typed.value !== digits) typed.value = digits;
    const halves = dayHalves();
    const time = readTyped(clockParts.hour.typed.value, clockParts.minute.typed.value, halves, clockTime.hour);
    if (time) chooseTime(time);
    if (part === 'hour' && typedWhole(part, digits, halves)) typeInto(clockParts.minute.typed);
  });
  typed.addEventListener('blur', () => {
    if (!clock.hidden) renderClock();
  });
  typed.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    if (part === 'hour') typeInto(clockParts.minute.typed);
    else leaveDialog.close();
  });
}
halfButtons.forEach((button, half) => button.addEventListener('click', () => chooseTime(joinTime({ ...clockTime, hour: (clockTime.hour % 12) + 12 * half }))));
clockType.addEventListener('click', () => {
  typeClock(!clockTyped);
  clockPart = 'hour';
  drawClock();
  if (clockTyped) typeInto(clockParts.hour.typed);
});
dial.addEventListener('pointerdown', (event) => {
  if (dialFinger || event.button) return;
  handThere = null;
  dialFinger = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  dial.setPointerCapture(event.pointerId);
  followFinger(event);
});
dial.addEventListener('pointermove', (event) => {
  if (dialFinger?.id !== event.pointerId) return;
  dialFinger.moved ||= Math.hypot(event.clientX - dialFinger.x, event.clientY - dialFinger.y) > FINGER_MOVED;
  followFinger(event);
});
dial.addEventListener('pointerup', (event) => {
  if (dialFinger?.id !== event.pointerId) return;
  dialFinger = null;
  dialLifted = event.timeStamp;
  pickNumber();
});
dial.addEventListener('pointercancel', () => {
  dialFinger = null;
  renderClock();
});
// (the mouse button a browser tells of after a finger would take the focus from the number it has been given: focusDial)
dial.addEventListener('mousedown', (event) => event.preventDefault());
// (by the keyboard and by a screen reader; the click that follows a finger has been answered as that was lifted)
dialNumbers.addEventListener('click', (event) => {
  const number = event.target.closest('[data-value]');
  if (!number || event.timeStamp - dialLifted < 700) return;
  clockTime = { ...clockTime, [clockPart]: Number(number.dataset.value) };
  drawClock();
  pickNumber();
});
dialNumbers.addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const to = numberTowards(clockPart, clockTime[clockPart], event.key, dayHalves());
  if (to === null) return;
  event.preventDefault();
  chooseTime(joinTime({ ...clockTime, [clockPart]: to }));
  focusDial();
});

/** Shuts what was opened last in the window: the clock, or all months before the calendar. Says whether there was any of it, before the window itself. */
function shutLast() {
  if (!clock.hidden) {
    handArrived();
    unfoldClock(false);
    leaveTimeOpen.focus();
    return true;
  }
  if (calendar.hidden) return false;
  const months = !allMonths.hidden;
  if (months) openMonths(false);
  else unfoldCalendar(false);
  (months ? monthName : leaveDay).focus();
  return true;
}
// (Back on an Android phone comes as `cancel`, and so would Escape; but the browser holds the window open only once for a
// page until something else is pressed, and Escape twice shuts two of them)
leaveDialog.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && shutLast()) event.preventDefault();
});
leaveDialog.addEventListener('cancel', (event) => {
  if (shutLast()) event.preventDefault();
});
leaveTime.addEventListener('input', () => {
  // (a field that is emptied, or not whole yet, is no time: what was set stays)
  if (leaveTime.value) chooseTime(leaveTime.value);
});
// (the field alone: days built anew as a finger comes down on one would lose its tap)
leaveTime.addEventListener('blur', () => {
  if (state.selection?.when?.at) renderLeaveTime();
});
leaveTime.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') leaveDialog.close();
});
leaveShow.addEventListener('click', () => leaveDialog.close());

// ---------- the details as a sheet ----------

// On a narrow screen the details are a sheet from the bottom of the screen.
// By itself it is as high as what it shows, up to the middle height. The bar
// at its top and its head move it: dragged, it follows the finger and comes
// to rest at one of three heights – its head alone, the middle, and up to
// the header card. Let go of slowly, that is the nearest one, and it closes
// well below the lowest; flicked, it is the next one in that direction, and
// it closes if there is none below.
// A tap on the bar takes it one height up, and from the highest back to the
// middle. What is listed below the head scrolls and does not move the sheet.
const sheetHandle = $('panel-handle');

/** The height of the sheet in px, or null for as high as it is by itself. */
function setSheetHeight(height) {
  sheetNatural = null;
  // (from the height it has by itself to one it is given: the style sheet can only glide between two numbers)
  if (height !== null && !panel.classList.contains('sized')) {
    panel.style.height = `${panel.offsetHeight}px`;
    panel.classList.add('sized');
    void panel.offsetHeight;
  }
  panel.style.height = height === null ? '' : `${Math.round(height)}px`;
  panel.classList.toggle('sized', height !== null);
  // (as high as it is by itself, as details opened anew are: neither at the top nor moved down by the card)
  if (height === null) {
    sheetAtTop = false;
    sheetOwn = null;
  }
}

/** The head of the sheet as it is seen: of the details, or of the question where to go that lies over them. */
const headShown = () => (state.asking ? question.head : panelHead);

/** The heights the sheet rests at, lowest first. */
function sheetHeights() {
  const safe = parseFloat(getComputedStyle(panel).paddingBottom) || 0;
  const low = sheetHandle.offsetHeight + headShown().offsetHeight + safe;
  const high = sheetTop($('controls').getBoundingClientRect().bottom, sheetGap());
  // (where the highest is lower than the middle, as on a phone on its side under the unfolded card, the middle is that)
  const middle = Math.min(Math.round(SHEET_MIDDLE * viewSize.y), high);
  return [Math.min(low, middle), middle, high];
}

/**
 * The highest the sheet comes up to, with the header card's foot at y: gap
 * below it. Where that leaves too little for the sheet's bar and head, as on
 * a phone on its side, the grip's strip gives way first, down to 8 px as
 * below the folded card; then the head runs off the foot of the screen,
 * never under the card. Where one asks where to go on so low a screen, whose
 * keyboard takes half of it, it goes up over the card (style.css).
 */
function sheetTop(foot, gap) {
  if (state.asking && lowSheet.matches) return viewSize.y - 8;
  const safe = parseFloat(getComputedStyle(panel).paddingBottom) || 0;
  const low = sheetHandle.offsetHeight + headShown().offsetHeight + safe;
  const room = viewSize.y - foot;
  return Math.round(Math.max(room - gap, Math.min(low, SHEET_MIDDLE * viewSize.y, room - 8)));
}

/**
 * How far below the header card's foot the details come up to at most: 8 px,
 * as between the card and the edge of the screen. Below the unfolded card on
 * a touch screen as far as its grip's strip reaches, so that the grip keeps
 * it over the map; folded, the grip reaches up into the card instead (see
 * gripReach), and the details have that room.
 */
function sheetGap(unfolded = !folded()) {
  // (nor has the card of a display a grip)
  if (!unfolded || gripRow.matches || state.display) return 8;
  // (how far the grip's row reaches below the card's edge, as it rests: style.css, .card-grip's margins)
  if (!controls.classList.contains('sized') && grip.getClientRects().length) gripFoot = Math.round(grip.getBoundingClientRect().bottom - controls.getBoundingClientRect().bottom);
  return gripFoot + 4 + GRIP_REACH_PX;
}
let gripFoot = 3;

/**
 * The details as the header card's foot goes to y: where it glides to, or
 * where a finger has it (now: there at once). A sheet resting at its highest
 * comes to rest gap below that foot; one lower stays where it is unless the
 * foot comes nearer than gap, and goes back to where it was as the foot
 * moves away again (sheetOwn).
 */
function followCard(foot, gap, now) {
  panel.classList.toggle('following', now && sheetOpen());
  if (!sheetOpen() || state.board !== null || panel.classList.contains('dragging')) return;
  const room = sheetTop(foot, gap);
  const own = sheetOwn ?? panel.offsetHeight;
  // (a sheet as high as it is by itself goes back to that, whatever it is by then, as where the screen was turned)
  const natural = sheetOwn === null ? !panel.classList.contains('sized') : sheetOwnNatural;
  const height = sheetAtTop ? room : Math.min(own, room);
  if (!sheetAtTop && natural && height >= own) {
    sheetOwn = null;
    if (panel.classList.contains('sized')) restNatural(now);
    return;
  }
  sheetOwn = !sheetAtTop && height < own ? own : null;
  sheetOwnNatural = sheetOwn !== null && natural;
  if (Math.abs(height - panel.offsetHeight) > 1) setSheetHeight(height);
}

/**
 * The sheet back to as high as it is by itself: a height of its own cannot
 * glide, so it glides to that height in px first, with the card's foot, and
 * is left to itself once there (now: under a finger, there at once).
 */
function restNatural(now) {
  const given = panel.style.height;
  panel.classList.remove('sized');
  panel.style.height = '';
  const natural = panel.offsetHeight;
  panel.classList.add('sized');
  panel.style.height = given;
  void panel.offsetHeight;
  setSheetHeight(natural);
  sheetNatural = natural;
  const done = () => {
    if (sheetNatural === natural && sheetOpen() && !panel.classList.contains('dragging')) setSheetHeight(null);
  };
  if (now || matchMedia('(prefers-reduced-motion: reduce)').matches) done();
  else setTimeout(done, 220);
}

/** Moves the map so that what is at the height y of the screen is not under the sheet, if there is room for it above. */
function clearOfSheet(y) {
  if (!narrowScreen.matches || panel.hidden || state.board !== null) return;
  // (following the visitor, the map goes up with them, and what is at that height as well: ownOffset)
  if (state.follow && state.position) return;
  const top = $('controls').getBoundingClientRect().bottom;
  // (just opened, it is still filling up: as far as it may get by itself)
  const bottom = panel.classList.contains('sized') ? panel.getBoundingClientRect().top : viewSize.y * (1 - SHEET_MIDDLE);
  const margin = 44;
  if (bottom - top < 3 * margin || y < bottom - margin) return;
  map.panBy([0, y - (bottom - margin)], { duration: 300 });
}

/**
 * Keeps the map's buttons in its corner clear of the details (#187): beside
 * them on a wide screen, above the sheet on a narrow one, moving with it,
 * and each hidden while the sheet leaves it no room below the header card.
 * A board has the map beside it, so the corner is free. The credits under
 * the buttons stay where they are.
 * The one that turns the map back to north, on top of the others while it is
 * there, needs more room than they do: where the header card leaves it none
 * on a narrow screen, it stands beside the uppermost of them that has some.
 * On a phone held sideways both cards are beside them: see sideways.
 */
function clearMapButtons() {
  const groups = [...map.getContainer().querySelectorAll('.maplibregl-ctrl-bottom-right > .maplibregl-ctrl-group:not([hidden])')];
  if (!groups.length) return;
  const move = (group, { x, y }) => { group.style.transform = x || y ? `translate(${x}px, ${y}px)` : ''; };
  const placed = () => {
    coverCredits();
    if (!facingHint.hidden) placeHint();
  };
  // (where they are without being moved)
  for (const group of groups) move(group, { x: 0, y: 0 });
  const boxes = new Map(groups.map((group) => [group, group.getBoundingClientRect()]));
  const rects = [...boxes.values()];
  const others = groups.filter((group) => group !== northGroup);
  const at = {
    // (with the one to north counted while it is not there either, so that the others do not move as it comes and goes)
    top: Math.min(...others.map((group) => boxes.get(group).top)) - (turnable ? NORTH_ROOM_PX : 0),
    bottom: Math.max(...rects.map((r) => r.bottom)),
    left: Math.min(...rects.map((r) => r.left)),
    right: Math.max(...rects.map((r) => r.right)),
  };
  const moved = { x: 0, y: 0 };
  let squeezed = false; // between the header card and a sheet
  // (as far from what they give way to as from the edge of the screen)
  const gap = Math.max(0, window.innerWidth - notch('right') - at.right);
  if (lowScreen.matches && !panel.hidden && state.board === null) {
    for (const [group, to] of sideways(boxes, at, gap)) {
      move(group, to ?? { x: 0, y: 0 });
      group.style.visibility = to ? '' : 'hidden';
    }
    placed();
    return;
  }
  const belowCard = () => $('controls').getBoundingClientRect().bottom + gap;
  if (rightToLeft() && !narrowScreen.matches) {
    // (right to left their corner is under the header card, a tall one in a low window, and the details are across the map)
    const card = $('controls').getBoundingClientRect();
    if (state.board === null && card.height && card.bottom > at.top && card.left < at.right) moved.x = card.left - gap - at.right;
  } else if (!panel.hidden && state.board === null) {
    const details = panel.getBoundingClientRect();
    if (!narrowScreen.matches) {
      if (details.bottom > at.top && details.left < at.right) moved.x = details.left - gap - at.right;
    } else if (details.top < at.bottom) {
      moved.y = details.top - gap - at.bottom;
      squeezed = true;
    }
  }
  const fits = (group) => boxes.get(group).top + moved.y >= belowCard();
  for (const group of groups) {
    move(group, moved);
    group.style.visibility = squeezed && !fits(group) ? 'hidden' : '';
  }
  if (boxes.has(northGroup) && narrowScreen.matches && state.board === null && !fits(northGroup)) {
    const north = boxes.get(northGroup);
    const beside = others.filter(fits).map((group) => boxes.get(group)).sort((a, b) => a.top - b.top)[0];
    if (beside) move(northGroup, { x: beside.left - gap - north.right, y: beside.top - north.top + moved.y });
    northGroup.style.visibility = beside ? '' : 'hidden';
  }
  placed();
}

/**
 * Where the map's buttons go on a phone held sideways with details open
 * (#424), for each group how far it is moved, or null where it has no room
 * and is hidden: beside the details, or right to left, where those are across
 * the map, in their corner, and below the header card, which is folded there.
 * What has no room on top of the others, in a window made low by the bars of
 * the browser, or below a card with a warning or one that the visitor has
 * unfolded, stands beside them, towards the middle of the map: in columns as
 * low as theirs, the button for the visitor's position first, then the one for
 * the full screen, and the one to north last, so that the others do not move
 * as it comes and goes. Beside the zoom alone they stand at its foot, clear of
 * the strip below the card that a finger takes for its grip. While the card
 * glides or is pulled, they stand as below the unfolded card, so that a finger
 * finds them where they were.
 */
function sideways(boxes, at, gap) {
  const card = controls.getBoundingClientRect();
  const cardFoot = controls.classList.contains('sized') ? Math.max(card.bottom, card.top + cardHigh) : card.bottom;
  const details = panel.getBoundingClientRect();
  const x = !rightToLeft() && details.bottom > at.top && details.left < at.right ? details.left - gap - at.right : 0;
  // (how high the buttons may stand in a column there)
  const highest = (left, right) => (card.left < right && card.right > left ? cardFoot + gap : gap);
  const groups = [...boxes.keys()];
  const to = new Map(groups.map((group) => [group, boxes.get(group).top >= highest(at.left + x, at.right + x) ? { x, y: 0 } : null]));
  const tops = groups.filter((group) => to.get(group)).map((group) => boxes.get(group).top).sort((a, b) => a - b);
  if (!tops.length) return to;
  const full = fullscreenButton.parentNode;
  const aside = [...groups.filter((group) => group !== northGroup && group !== full), full, northGroup].filter((group) => to.get(group) === null);
  let left = at.left + x;
  let y = Infinity;
  for (const group of aside) {
    const box = boxes.get(group);
    if (y + box.height > at.bottom) {
      left -= gap + box.width;
      // (level with the uppermost of the others that is clear of the card there)
      y = tops.find((top) => top >= highest(left, left + box.width) && top + 2 * box.height + gap <= at.bottom) ?? at.bottom - box.height;
      if (y < highest(left, left + box.width)) break;
    }
    to.set(group, { x: left - box.left, y: y - box.top });
    y += box.height + gap;
  }
  return to;
}

/**
 * The credits of the map where the details lie over them, as the sheet does
 * on a narrow screen: out of the keyboard's way as well (WCAG 2.4.11). Where
 * they stand above the details, as over a board on a phone, they stay as
 * they are. What lies over their middle says which.
 */
function coverCredits() {
  const credits = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
  if (!credits) return;
  const box = credits.getBoundingClientRect();
  // (credits made inert are passed over by elementFromPoint, as by a tap: what is under them, or over them)
  credits.inert = !panel.hidden && box.width > 0 && panel.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
}
const clearing = new ResizeObserver(() => {
  clearMapButtons();
  placeBubbles();
  cardsMove();
});
clearing.observe(panel);
// (and their corner: the credits below them fold up once the map is there, which moves the buttons down, #254)
clearing.observe(map.getContainer().querySelector('.maplibregl-ctrl-bottom-right'));
// (and the header card, as high as it is unfolded: right to left it lies over their corner, and on a narrow screen it
// takes the room of the one on top)
clearing.observe($('controls'));
map.on('resize', () => {
  clearMapButtons();
  placeBubbles();
  cardsMove();
});


/** The sheet comes to rest at a height, and what is chosen on the map stays in sight above it. */
function restSheet(height) {
  sheetOwn = null;
  sheetAtTop = height !== null && height >= sheetHeights()[2] - 1;
  setSheetHeight(height);
  // (once it has got there: the way up is a transition of the style sheet)
  setTimeout(() => {
    if (state.chosenAt && state.selection && sight?.selection !== state.selection) clearOfSheet(state.chosenAt.y);
  }, 220);
}

// The card's foot: the card grows by its status line, as where the delay data
// is out, or as it unfolds and folds without gliding (a touch on the map). A
// sheet resting up to it, or under it then, moves down to stay below it, its
// bar and buttons in reach, and up again as the card shrinks. While the card
// glides or is pulled the sheet is with it already (followCard).
new ResizeObserver(() => {
  const card = $('controls');
  if (!sheetOpen() || state.board !== null) return;
  if (panel.classList.contains('dragging') || card.classList.contains('dragging') || card.classList.contains('sized')) return;
  if (sheetAtTop) setSheetHeight(sheetHeights()[2]);
  // (lower down: moved only as far as the foot needs, and back to its own height as the foot goes, also where the screen
  // was turned)
  else followCard(card.getBoundingClientRect().bottom, sheetGap(), false);
}).observe($('controls'));

sheetHandle.addEventListener('click', () => {
  // (on a board the bar is the grip of its edge, see "the board")
  if (state.board !== null) return;
  const heights = sheetHeights();
  const now = panel.offsetHeight;
  // one up from where it is, and from the highest back to the middle
  const next = heights.find((height) => height > now + 4) ?? heights[1];
  // (where it can go neither way under the unfolded card, as on a phone on its side: the card folds, and it goes up)
  if (card.unfolded && Math.abs(next - now) <= 4) {
    restSheet(heights[2]);
    restCard(true);
  } else restSheet(next);
});

/** Has a finger on a part of the sheet's top drag the sheet: on its bar, its head or that of the question where to go. */
let sheetDrag = null;
{
  let drag = null; // while a finger is down on the bar or the head: where it began and whether it has moved enough to drag
  const begin = (event) => {
    // (in a field a finger puts the caret, and moves what is typed)
    if (!narrowScreen.matches || state.board !== null || !event.isPrimary || event.button !== 0 || event.target.matches('input')) return;
    drag = { id: event.pointerId, y: event.clientY, height: panel.offsetHeight, moved: false, last: [[event.timeStamp, event.clientY]] };
    // From here on all of it comes to this part, wherever the pointer goes: a
    // finger does that by itself, a mouse does not. Not from a button in the
    // head or the corner, though, until it moves: a click on it would then be
    // one on the head.
    if (event.currentTarget === sheetHandle || !event.target.closest('button')) event.currentTarget.setPointerCapture(drag.id);
  };
  const move = (event) => {
    // (not on details that closed under the finger: see end)
    if (!drag || event.pointerId !== drag.id || panel.hidden) return;
    const by = drag.y - event.clientY;
    if (!drag.moved) {
      if (Math.abs(by) < SHEET_DRAG_PX) return;
      drag.moved = true;
      event.currentTarget.setPointerCapture(drag.id);
      panel.classList.add('dragging');
      // (what is typed into the question where to go waits, and a keyboard on the screen goes away: the field brings both back)
      if (state.asking && question.node.contains(document.activeElement)) document.activeElement.blur();
    }
    const [, , high] = sheetHeights();
    // (a little past the highest, as a sign that it goes no further, but not under the card)
    const below = viewSize.y - $('controls').getBoundingClientRect().bottom - 2;
    setSheetHeight(Math.max(24, Math.min(high + 16, Math.max(high, below), drag.height + by)));
    drag.last.push([event.timeStamp, event.clientY]);
    if (drag.last.length > 5) drag.last.shift();
  };
  const end = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { moved, last, height: from } = drag;
    drag = null;
    if (!moved) return;
    panel.classList.remove('dragging');
    // A tap ends in a click, a drag must not: on the bar it would move the sheet again, on a button in the head press it.
    const swallow = (click) => {
      click.stopPropagation();
      click.preventDefault();
    };
    panel.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => panel.removeEventListener('click', swallow, { capture: true }), 300);
    // (the details closed while it was dragged, as by Escape: they open next time as high as they are by themselves)
    if (panel.hidden) {
      setSheetHeight(null);
      return;
    }
    const [[t0, y0]] = last;
    const [t1, y1] = last.at(-1);
    const speed = t1 > t0 ? (y0 - y1) / (t1 - t0) : 0; // px per ms, upwards
    const now = panel.offsetHeight;
    const heights = sheetHeights();
    let rest; // the height to come to rest at, or undefined to close
    if (event.type === 'pointercancel') rest = heights[1];
    else if (speed > SHEET_FLICK) rest = heights.find((height) => height > now) ?? heights.at(-1);
    else if (speed < -SHEET_FLICK) rest = [...heights].reverse().find((height) => height < now);
    else if (now >= heights[0] - SHEET_CLOSE_PX) rest = heights.reduce((best, height) => (Math.abs(height - now) < Math.abs(best - now) ? height : best));
    // Pulled on up past its highest, under the unfolded card, or flicked up from
    // there: the card folds, and the sheet goes up with its foot.
    const top = heights[2];
    if (rest === undefined) closePanel();
    else if (card.unfolded && rest >= top - 1 && event.type !== 'pointercancel' && (now > top + 4 || (speed > SHEET_FLICK && from >= top - 1))) {
      restSheet(top);
      restCard(true);
    } else restSheet(rest);
  };
  // (and the buttons in its corner, as those in the head: all of the top edge moves the sheet, a button presses only
  // where the finger does not move)
  sheetDrag = (part) => {
    part.addEventListener('pointerdown', begin);
    part.addEventListener('pointermove', move);
    part.addEventListener('pointerup', end);
    part.addEventListener('pointercancel', end);
  };
  for (const part of [sheetHandle, panelHead, ...panel.querySelectorAll(':scope > .heart, :scope > .board-toggle, :scope > .share, :scope > .close')]) sheetDrag(part);
}

// On a wide screen the details are a card at the side, as high as they are by themselves.
narrowScreen.addEventListener('change', () => {
  setSheetHeight(null);
  // (while one asks where to go: as high as that needs it, and after it as high as the details are by themselves)
  if (state.asking) state.asking.sheet = null;
  raiseSheet();
});
map.on('resize', () => {
  if (state.asking && sheetAtTop) raiseSheet();
  fitQuestion();
  // (on its way back to as high as it is by itself, which is another height now)
  if (sheetNatural !== null) restNatural(false);
  bringAgain();
});

// (the way back after a choice waits for a dialog to close, see offerLanguage)
for (const dialog of [aboutDialog, notesDialog, choiceDialog, leaveDialog, travelDialog, languagesDialog]) dialog.addEventListener('close', () => UNDO && offerLanguage());

// A dialog is a sheet on a narrow screen as well: its bar and its heading
// drag it down, and let go of far enough down it closes.
for (const [dialog, ...parts] of [[aboutDialog, $('about-handle'), $('about-title')], [notesDialog, $('notes-handle'), $('notes-title')], [choiceDialog, $('choice-handle'), $('choice-title')], [leaveDialog, $('leave-handle'), $('leave-title')], [travelDialog, $('travel-handle'), $('travel-title')], [languagesDialog, $('languages-handle'), $('languages-title')]]) {
  let drag = null;
  const shift = (px) => { dialog.style.transform = px ? `translateY(${Math.round(px)}px)` : ''; };
  const begin = (event) => {
    if (!narrowScreen.matches || !event.isPrimary || event.button !== 0) return;
    drag = { id: event.pointerId, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(drag.id);
  };
  const move = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const by = event.clientY - drag.y;
    if (!drag.moved) {
      if (Math.abs(by) < SHEET_DRAG_PX) return;
      drag.moved = true;
      dialog.classList.add('dragging');
    }
    shift(Math.max(0, by));
  };
  const end = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { moved, y } = drag;
    drag = null;
    if (!moved) return;
    dialog.classList.remove('dragging');
    shift(0);
    if (event.type !== 'pointercancel' && event.clientY - y > SHEET_CLOSE_PX) dialog.close();
  };
  for (const part of parts) {
    part.addEventListener('pointerdown', begin);
    part.addEventListener('pointermove', move);
    part.addEventListener('pointerup', end);
    part.addEventListener('pointercancel', end);
  }
}

// ---------- the board (#81) ----------

// The details of a stop enlarge into a board, for a screen that shows the
// departures there: the same on every screen, a dashboard whatever its size.
// On a screen wider than high the map is on the left and the board on the
// right; on one standing upright, a phone among them, the map is above and
// the board below (style.css). The edge between them is dragged by the grip
// in its middle, from a narrow board to all of the screen, where the map is
// gone; the map keeps the stop in its middle. The board is part of the
// address of the stop (board=<share>, display.js), so that the address opens
// it again, and with display=fixed puts it on a wall.

const upright = matchMedia('(orientation: portrait)'); // as in style.css
// The data of the timetable are credited on the map; with all of the screen
// the board does that itself (loadArea).
let boardCredits = '';
// (what a board took last, for the next one)
let boardWas = BOARD_SHARE;

/**
 * Enlarges the details of the open stop into a board that takes this share
 * of the screen, or makes it the details again (null).
 * @param written whether the address is to say so now: not while the edge is dragged
 */
function setBoard(share, written = true) {
  const was = state.board;
  state.board = share;
  if (state.selection) state.selection.boardFilled = 0;
  // (the settings hang at the gear of the card, or at that of a board that fills the screen)
  if (!settings.hidden && (was === 100) !== (share === 100)) showSettings(false);
  const root = document.documentElement;
  if (share === null) {
    delete root.dataset.board;
    root.style.removeProperty('--board');
  } else {
    boardWas = share;
    // (a board has the header card in full, or its title alone: back at the details the card is folded, as they open)
    card.unfolded = false;
    showFold();
    root.dataset.board = share === 100 ? 'alone' : '';
    root.style.setProperty('--board', `${share}%`);
  }
  if ((was === null) !== (share === null)) {
    // (a sheet has a height of its own, a board its share; in the map's corner there is room for the map's own buttons)
    setSheetHeight(null);
    // (the map goes to the ways of connections as their board is opened, and as it is made small again unless it was moved meanwhile)
    if (state.selection?.type === 'journeys' && share !== null) Object.assign(state.selection, { fit: true, kept: false });
    else if (state.selection?.type === 'journeys' && written) state.selection.fit = true;
    showSelection();
    const at = state.selection?.data;
    // (all its lines, where the step it is at showed those and they are not there yet: see showView)
    // (a list from a trip's arrival, or with the stops close by, is not a board's, which is from now, of the stop alone:
    // asked again either way, #428)
    const around = state.selection?.type === 'station' && at && (state.selection.arrival || state.selection.near);
    if (share === null && ((state.view === 'lines' && at && !at.lines) || around)) loadSelection();
    if (share !== null && state.selection?.type === 'station' && at) {
      showBoardStops(at);
      // (the further stops it had before it was made small, with their departures as they are now)
      if (state.extra.length || around) loadSelection();
    }
    // (until their ways are there: fitList)
    if (share !== null && state.selection?.type === 'journeys' && at && state.selection.fit) showBoardPlaces([at.from, at.to]);
  }
  showBoardButton();
  if (written) writeBoard();
}

/** Puts the board into the address of the page, or takes it out. */
function writeBoard() {
  if (state.display) writeAddress();
  else history.replaceState(history.state, '', `${location.pathname}${boardQuery(location.search, state.board, state.extra, state.lines, whenHere())}`);
}


/**
 * The departures of a stop as a board: the line, where it goes and when it
 * leaves, in type that grows with the board (style.css), as many as there is
 * room for (fitBoard). A row is not a button: a board is read, not operated.
 * A board of several stops has them in blocks, each one list (see "a board of
 * several stops"): in one column the first block's heading is the head of the
 * board, in columns each block has its own.
 */
function renderBoard(board) {
  const times = state.times;
  const entries = boardEntries(board);
  const blocks = boardBlocks(entries[0], entries.slice(1));
  const controls = !state.display;
  const columns = boardColumns(blocks.length);
  renderedColumns = columns;
  const headings = blocks.map((block, i) => blockHeading(block, i, i ? 'h3' : 'h2', controls, entries.length));
  // (the lines chosen are those of the open stop, whose block is the first; on a wall, where nobody opens a filter,
  // nothing below the name, or the lines it shows where a filter was kept for it: wallLines)
  const sub = (i = 0) => (FIXED ? (i ? null : wallLines(blocks[0])) : i ? el('p', { class: 'sub', text: t('departures.title') }) : departuresSub(true));
  const clock = boardClock();
  // (the notes of the open stop in the head in either case: over the first column in columns)
  const head = (columns > 1 ? [...clock, notesList(board.notes)] : [headings[0], sub(), ...clock, notesList(board.notes)]).filter(Boolean);
  const sections = blocks.map((block, i) => el('section', { class: 'board-block' }, [
    ...(columns > 1 ? [headings[i], sub(i)].filter(Boolean) : i ? [headings[i]] : []),
    ...blockRows(block, times, i === 0),
  ]));
  const blocksNode = el('div', { class: `board-blocks${columns > 1 ? ' columns' : ''}` }, sections);
  blocksNode.style.setProperty('--columns', columns);
  fillPanel(
    [el('div', { class: `panel-head board-head${columns > 1 ? ' columns' : ''}` }, head)],
    blocksNode,
    // (another stop: up to BOARD_STOPS, and not on a wall)
    ...(controls && entries.length < BOARD_STOPS ? addStop(blocks) : []),
    boardCreditsNode(),
  );
  fitBoard();
}

/** The clock in the head of a board, where one is wanted. */
const boardClock = () => (state.clock ? [el('p', { class: 'board-clock', text: formatTime(now()) })] : []);

/** The credits at the foot of a board, which are in view where the map with its own is not (style.css). */
function boardCreditsNode() {
  const credits = el('p', { class: 'board-credits' });
  // (right to left each part on its own: the name by its letters, the credits as a sentence of the page, whose sources are Latin)
  const parts = [escapeHtml(siteName), boardCredits].filter(Boolean);
  credits.innerHTML = (textDirection(language) === 'rtl' ? parts.map((part, i) => `<bdi${part === boardCredits && i ? ' dir="rtl"' : ''}>${part}</bdi>`) : parts).join(' · ');
  return credits;
}

/**
 * The connections from a stop to another as a board (#438): their way, when
 * they leave and arrive and in how many minutes, in the type of a board, as
 * many as there is room for (fitBoard). Like a stop's it is read, not
 * operated: to open one of them, or to change where from and where to, it is
 * made small again.
 */
function renderJourneysBoard(shown, context) {
  fillPanel([journeysBoardHeadNow(shown)], boardBlock(journeysBoard(shown, context).map((node) => toDom(node))), boardCreditsNode());
  fitJourneysBoard();
}

/** Shows as many connections as a board has room for, and their ways on the map; and asks for what it needs beside them (fillBoard). */
function fitJourneysBoard() {
  fitBoard();
  const { selection } = state;
  if (selection?.type !== 'journeys' || !selection.data || selection.left) return;
  showWays(selection, connectionsOnMap(selection));
  fillBoard();
}

/** The connections a board has room for: the first ones, or the last ones of one that ends with the connection that matters (boardShown, #470), as `toEnd` says. */
function rowsOnBoard(selection) {
  const { shown, about } = boardShown(fromHere(selection), journeysContext());
  const rows = boardRows();
  return { toEnd: Boolean(about.end), rows: about.end ? shown.slice(Math.max(0, shown.length - rows)) : shown.slice(0, rows) };
}

/** The connections whose ways are on the map (#438): those the list shows, or those a board has room for; none where it fills the screen. */
function connectionsOnMap(selection) {
  if (state.board === 100) return [];
  return state.board === null ? connectionsShown(fromHere(selection), now()) : rowsOnBoard(selection).rows;
}

/** Whether a board of connections has room for another row: all of its rows are shown, with as much below them as the lowest takes. */
function roomForRow() {
  const list = panelBody.querySelector('.board-rows.conns');
  if (!list) return true;
  const rows = [...list.children].filter((row) => !row.classList.contains('day'));
  if (rows.some((row) => row.hidden)) return false;
  const room = list.getBoundingClientRect().bottom - [...list.children].at(-1).getBoundingClientRect().bottom;
  return room >= Math.min(...rows.map((row) => row.offsetHeight));
}

/** How many connections a board of them has room for: those of its rows that are shown. */
const boardRows = () => panelBody.querySelectorAll('.conn:not([hidden], .walk-only)').length;

/**
 * What a board of connections is to ask for more with, or null. The list's
 * own question brings the next ones anew each minute; of the rows after them
 * it is the first whose delays are as they were LATER_MS ago, or that was
 * given without realtime data where the list has some (#462). Where all are
 * current, but there is room for another row: from after the last one. From
 * right after the one before it, as a late train may have made up time since
 * and leave earlier than it is held with. One that ends with the connection
 * that matters (#470) goes the other way: the last of the old ones first, up
 * to right before the one after it, and further back where there is room.
 * @returns { since } or { before } for the question (selectionUrl)
 */
function boardNeeds(selection) {
  const { data } = selection;
  // (as the server has them: from where the visitor is, a list shows them with their walk from there, fromPlace)
  const held = new Map([...data.connections, ...(data.also ?? [])].map((one) => [connectionKey(one), one]));
  const { rows, toEnd } = rowsOnBoard(selection);
  const isOld = (one) => Date.now() - one?.got >= LATER_MS || (one?.noRealtime && givenLive(data));
  const shown = rows.map((one) => held.get(connectionKey(one)));
  const departures = data.connections.map(({ departure }) => departure);
  if (toEnd) {
    const old = shown.findLast(isOld);
    if (!old) return data.earlier > now() && roomForRow() ? { before: data.earlier } : null;
    const after = departures.filter((departure) => departure > old.departure);
    return { before: after.length ? Math.min(...after) : old.departure + 60 };
  }
  const old = shown.find(isOld);
  if (!old) return data.later !== null && roomForRow() ? { since: data.later } : null;
  const before = departures.filter((departure) => departure < old.departure);
  return { since: before.length ? Math.max(...before) + 1 : old.departure };
}

/**
 * Asks for what a board of connections still needs (boardNeeds), one question
 * at a time and FILLED after each answer to the list's own at the most, as
 * its rows may all be ones that cannot be reached. Without a word: the rows
 * it has stay as they are until the others are there.
 */
async function fillBoard() {
  const { selection } = state;
  if (state.board === null || selection?.type !== 'journeys' || !selection.data || selection.left) return;
  // (nor where that would only be in vain or in the way: without a connection, with the server too busy, with a question on its way)
  if (selection.failing || selection.busy || selection.laterBusy || selection.loadingLater || selection.loadingEarlier || selection.asking || journeysContext().waiting || selection.boardFilled >= FILLED) return;
  const asked = boardNeeds(selection);
  if (asked === null) return;
  const { askedWith } = selection;
  selection.boardFilled += 1;
  selection.loadingLater = true;
  const res = await askServer(selectionUrl({ ...selection, ...asked })).catch(() => null);
  const more = res?.ok ? await res.json().catch(() => null) : null;
  selection.loadingLater = false;
  // (for settings the list is not for any more: its own answer has reset the count)
  if (selection.askedWith === askedWith) {
    if (more) selection.data = asked.before ? renewEarlier(selection.data, taken(more), asked.before) : renewConnections(selection.data, taken(more), asked.since);
    // (no answer, or the server is too busy: not before the list's own question has been answered again)
    else selection.boardFilled = FILLED;
  }
  if (state.selection === selection && !selection.left) showSelection();
}

/** The head of such a board as it is now: with the clock, and the note that the connection is lost. */
function journeysBoardHeadNow(shown) {
  return toDom(journeysBoardHead(shown, { ...drawing(), without: leftOut(), when: state.selection?.when, over: state.selection?.over }, ...boardClock(), notesList([])));
}

/** What a board that is one list has below its head. */
const boardBlock = (nodes) => el('div', { class: 'board-blocks' }, [el('section', { class: 'board-block' }, nodes)]);

/** A word in place of the rows of such a board, as large as they are. */
const boardMessage = (text, name = '') => boardBlock([el('p', { class: `panel-empty${name} alone`, text })]);

/**
 * What a board on a wall says below the stop's name where a filter was kept
 * for it ("Als Wandbildschirm" keeps it in the address): "Linien" and the
 * badges of the lines it shows, a line of which it shows only some
 * directions with them, as nobody passing it can open the filter; where
 * further stops share its list, from which stop, as the filter is the open
 * stop's. Null where it shows every line, or before the directions are known.
 */
function wallLines(block) {
  const list = stopDirections();
  const chosen = list && state.lines.length ? chosenWays(state.lines, list) : [];
  if (!chosen.length) return null;
  const both = kindsSaid(list);
  const lines = [];
  for (const way of chosen) {
    const line = lines.find((one) => one.mode === way.mode && one.line === way.line);
    if (line) line.ways.push(way);
    else lines.push({ mode: way.mode, line: way.line, ways: [way] });
  }
  // (of a line some directions: where they go, a place once where all its directions there are shown; heard as the filter's
  // chip says it, "Tram 4 nach Gibitzenhof", not the arrow)
  const placesOf = (ways) => [...new Set(ways.map((way) => (list.filter((other) => other.mode === way.mode && other.line === way.line && other.to === way.to).every((other) => ways.includes(other)) ? way.to : directionName(way, list))))].join(', ');
  // (from which stop where further stops share its list, first, as it is said of all its lines: "Linien ab Plärrer", in
  // the rows' words)
  return el('p', { class: 'sub board-lines' }, [
    el('span', { text: block.length > 1 ? `${t('board.lines')} ${t('board.from', { stop: namesOf(block).rows[0] })}` : t('board.lines') }),
    ...lines.flatMap(({ mode, line, ways }, i) => {
      const some = ways.length < list.filter((way) => way.mode === mode && way.line === line).length;
      const said = some ? t('choice.direction', { line: lineSaid(line, mode), to: placesOf(ways) }) : lineSaid(line, mode);
      const badge = toDom(lineBadge(line, mode, drawing(), both.has(line)));
      badge.setAttribute('aria-hidden', 'true');
      return [' ', el('span', { class: 'board-line' }, [
        badge,
        ...(some ? [el('span', { 'aria-hidden': 'true' }, [el('span', { class: 'arrow', text: rightToLeft() ? '←' : '→' }), placesOf(ways)])] : []),
        el('span', { class: 'spoken', text: `${said}${i < lines.length - 1 ? commaOf(language).trim() : ''}` }),
      ])];
    }),
  ]);
}

// Whether the question of "Weitere Haltestelle" is open: the board is drawn anew with every answer of the server.
let addingAsked = false;

/**
 * "Weitere Haltestelle" at the foot of a board (#163): it asks how, as a list
 * of its own or together with a stop the board has (in its list), and then
 * the search finds the stop (startAdding).
 */
function addStop(blocks) {
  const close = () => {
    addingAsked = false;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
  };
  const choose = (block) => () => {
    addingAsked = false;
    startAdding(block);
  };
  const menu = el('div', { class: 'board-add-menu', id: 'board-add-menu' }, [
    el('button', { type: 'button', data: { focus: 'add-own' }, onclick: choose(null) }, [el('span', { text: t('board.own') })]),
    ...blocks.map((block, i) => el('button', { type: 'button', data: { focus: `add-into:${i}` }, onclick: choose(i) }, [el('span', { text: t('board.mergeTitle', { stop: namesOf(block).full[0] }) })])),
  ]);
  menu.hidden = !addingAsked;
  menu.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    close();
    button.focus();
  });
  const button = el('button', { type: 'button', class: 'board-add', 'aria-expanded': String(addingAsked), 'aria-controls': 'board-add-menu', data: { focus: 'add' }, onclick: () => {
    if (addingAsked) return close();
    addingAsked = true;
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    menu.querySelector('button').focus();
  } }, [icon(mdiPlus), el('span', { text: t('board.another') })]);
  return [button, menu];
}

/** One departure on a board; in a list of several stops, with the stop it leaves from under where it goes. */
function boardRow(dep, times, from = null, both = false) {
  // (a delay shows where there is one: on time the board says nothing; with none reported while delays come in for
  // others, the map's question mark, which tells it from one on time)
  const delay = Math.round((dep.delay ?? 0) / 60) === 0 ? null : dep.delay;
  const unknown = delaysLive() && !dep.cancelled && (dep.delay === null || dep.delay === undefined);
  // (with the time it leaves, as a sum with the planned time; before the minutes, alone)
  // (with both times, on a narrow board where the time of day stands in the sum below the minutes, beside its time as
  // a sum would be, "13:40+?"; style.css hides the time and the sign on a wide one, where the time has its column)
  const unknownBoth = () => el('span', { class: 'delay', data: { delay: 'none' } }, [
    el('span', { class: 'planned' }, [el('span', { 'aria-hidden': 'true', text: clockOf(formatTime(dep.planned)) }), el('span', { class: 'spoken', text: `${t('departures.planned', { time: formatTime(dep.planned) })} ` })]),
    el('span', { class: 'unknown-sign', 'aria-hidden': 'true', text: '+' }),
    el('span', { 'aria-hidden': 'true', text: '?' }),
    el('span', { class: 'spoken', text: t('departures.noDelay') }),
  ]);
  // (further off than an hour, the time of day stands where the minutes do, and with both not twice: there the question
  // mark alone)
  const far = minutesUntil(leavesAt(dep)) > MINUTES_MAX;
  const shown = unknown ? (times === 'both' && !far ? unknownBoth() : toDom(unknownDelayOf(drawing(), times !== 'minutes'))) : times === 'minutes' ? delayNode(delay) : delaySum(dep.planned, delay);
  const late = delayCell(shown, dep.warnings, dep.warnings.length > 0);
  const at = (shown = true) => el('span', { class: 'at', text: shown ? formatTime(leavesAt(dep)) : '' });
  const when = dep.cancelled ? [el('span', { class: 'gone', text: t('departures.cancelled') })]
    : times === 'time' ? [at(), late]
      : times === 'minutes' ? [late, minutesNode(dep, 'time')]
        : [at(!far), late, minutesNode(dep, 'time')];
  // (on a narrow board a name may break where a bracket meets a word, as the railways write "Neustadt(Aisch)Bahnhof":
  // hyphenation finds no place there, and the second line would otherwise cut a word anywhere; what is in brackets is
  // not hyphenated, so that it moves to the next line whole; style.css)
  const parts = dep.to.split(/(\([^()]*\))/).filter(Boolean);
  const name = from === null
    ? el('span', { class: 'name' }, parts.flatMap((part, i) => [
      ...(i && !/\s$/.test(parts[i - 1]) && !/^\s/.test(part) ? [document.createElement('wbr')] : []),
      /^\(.*\)$/.test(part) ? el('span', { class: 'bracket', text: part }) : part,
    ]))
    : el('span', { class: 'name from' }, [el('span', { class: 'to', text: dep.to }), el('span', { class: 'stop', text: t('board.from', { stop: from }) })]);
  return el('li', { class: dep.cancelled ? 'cancelled' : '' }, [
    toDom(lineBadge(dep.line, dep.mode, drawing(), both)),
    name,
    el('span', { class: 'platform', text: platformText(dep.platform) }),
    el('span', { class: `when times-${times}` }, when),
  ]);
}

/** What a block of a board shows below its heading: the stops of it the timetable does not have, and its departures. */
function blockRows(block, times, open = false) {
  const gone = block.filter((entry) => entry.known?.gone).map((entry) => el('p', { class: 'board-gone', text: t('board.gone', { stop: nameOf(entry) }) }));
  const shown = block.filter((entry) => entry.known?.departures);
  // (a message that stands where the block's rows would, being all it has: as large and as dark as its rows would be,
  // read from where they can be, as on a wall, #374)
  const alone = (node) => {
    node.classList.add('alone');
    return node;
  };
  // (not yet there: the block waits for them, and without a connection says that they load once it is back; so the open
  // stop's, of other lines than those chosen)
  const notYet = [...gone, alone(el('p', { class: 'panel-empty', text: t('panel.loadFailed') }))];
  if (open && otherLinesHeld()) return notYet;
  if (!shown.length) {
    if (state.selection?.failing && block.some((entry) => !entry.known?.gone)) return notYet;
    // (alone only where nothing else comes: beside a stop whose departures are on their way, a note on it, as before)
    return block.every((entry) => entry.known?.gone) ? gone.map(alone) : gone;
  }
  const { rows: from } = namesOf(block);
  const merged = shown.length > 1;
  // (where the connection is lost, each stop's with those held for that, which move up as others leave, as many as its
  // answer listed, #364; those of them whose answer is older than STALE_S with their delays grey, see departureLists)
  const staleRows = new Set();
  let heldMore = false;
  const heldOf = (entry) => {
    const { departures, more, reserve } = heldDepartures(entry.known.departures, now(), true, entry.known.departures.departures.length || Infinity);
    if (now() - (entry.known.departures.laterNow ?? -Infinity) >= STALE_S) for (const dep of reserve) staleRows.add(dep);
    heldMore ||= more;
    return departures;
  };
  const listOf = heldShown() ? heldOf : (entry) => entry.known.departures.departures;
  const listed = merged ? mergedDepartures(shown, listOf) : listOf(shown[0]).map((dep) => ({ dep, from: null }));
  // (not those that have left, GONE_S)
  const departures = listed.filter(({ dep }) => !leftAlready(dep, now()));
  // (the badges of a name the block's stops have in two kinds say their kind)
  const kinds = twoKinds(shown.map((entry) => entry.known.departures.today), departures.map(({ dep }) => dep));
  const rows = departures.map((each) => boardRow(each.dep, times, merged ? from[block.indexOf(each.from)] : null, kinds.has(each.dep.line)));
  departures.forEach((each, i) => rows[i].classList.toggle('stale', staleRows.has(each.dep)));
  // (where the next day begins, a line across the board says so)
  const split = tomorrowAt(departures.map(({ dep }) => dep));
  if (split >= 0) rows.splice(split, 0, el('li', { class: 'day' }, [el('span', { text: t('departures.tomorrow') })]));
  // (where the connection is lost, the page does not know there are none: the note in the head says why it is empty;
  // after the rows, that more come once it is back, but only once nothing more is held for that, #364)
  const lost = state.selection?.failing && !heldMore ? toDom(whenBack(drawing())) : null;
  if (!rows.length) return [...gone, alone(lost ?? el('p', { class: 'panel-empty', text: t('departures.none') }))];
  return [...gone, el('ul', { class: `board-rows times-${times}` }, rows), lost].filter(Boolean);
}

/** Shows as many departures as each list of the board has room for: whole rows, those that do not fit hidden. */
function fitBoard() {
  // That more come once the connection is back (see "a connection lost"):
  // under the rows of a block where all it holds are shown. So the rows are
  // fitted without it, then again with it where they all fit, and once more
  // without it where it took the room of a row.
  const lines = [...panelBody.querySelectorAll('.board-block .when-back')];
  const cut = (line) => [...(line.parentElement.querySelector('.board-rows')?.children ?? [])].some((row) => row.hidden);
  const counts = () => [...panelBody.querySelectorAll('.board-rows')].map((list) => [...list.children].filter((row) => !row.hidden).length);
  for (const line of lines) line.hidden = true;
  fitRows();
  const shown = lines.filter((line) => !cut(line));
  if (!shown.length) return;
  const without = counts();
  for (const line of shown) line.hidden = false;
  fitRows();
  // (where it took the room of a row, of its block or another's: not there, but in a block with no rows left, all it has)
  if (counts().every((count, i) => count >= without[i])) return;
  for (const line of shown) if (line.parentElement.querySelector('.board-rows')) line.hidden = true;
  fitRows();
}

/** Fits the rows of a board to its blocks, as they are now. */
function fitRows() {
  const lists = [...panelBody.querySelectorAll('.board-rows')];
  // (all shown first: the blocks are shared out by how much they have, then each list is cut where its block ends)
  for (const list of lists) for (const row of list.children) row.hidden = false;
  shareBoard();
  fitWays(lists.flatMap((list) => [...list.querySelectorAll('.conn')]));
  // (where even the smallest type leaves too little room, the last blocks end below the board's)
  const end = panelBody.querySelector('.board-blocks')?.getBoundingClientRect().bottom ?? Infinity;
  const cuts = lists.map((list) => {
    const room = Math.min(list.getBoundingClientRect().bottom, end) + 0.5;
    const rows = [...list.children];
    return { rows, room, toEnd: list.classList.contains('to-end'), over: rows.findIndex((row) => row.getBoundingClientRect().bottom > room) };
  });
  for (const { rows, over, room, toEnd } of cuts) {
    if (toEnd) {
      keepEnd(rows, room);
      continue;
    }
    if (over >= 0) {
      for (const row of rows.slice(over)) row.hidden = true;
      // (the rows left can take less room than they did: a later one no longer widens a column of times, and a name
      // then needs a line less; so those that fit now come back, one at a time)
      for (const row of rows.slice(over)) {
        row.hidden = false;
        if (row.getBoundingClientRect().bottom > room) {
          row.hidden = true;
          break;
        }
      }
    }
    // (the line of the next day goes with the row it stands over)
    const shown = rows.filter((row) => !row.hidden);
    if (shown.at(-1)?.classList.contains('day')) shown.at(-1).hidden = true;
  }
  // (and the ways of the rows left have the room that a later one's times took)
  fitWays(lists.flatMap((list) => [...list.querySelectorAll('.conn:not([hidden])')]));
}

/**
 * The rows of a board that ends with the connection that matters (#470), and
 * what is said after it: where there is no room for all, the first ones go,
 * each day with its name for as long as one of its rows is there. The last
 * row stays, before any name, and what is said after it.
 */
function keepEnd(rows, room) {
  const is = (row, name) => row.classList.contains(name);
  const fits = () => rows.findLast((row) => !row.hidden).getBoundingClientRect().bottom <= room;
  const last = rows.findLast((row) => is(row, 'conn'));
  const nameOf = (row) => rows.slice(0, rows.indexOf(row)).findLast((one) => is(one, 'day'));
  const alone = (name) => rows.every((row) => !is(row, 'conn') || row.hidden || nameOf(row) !== name);
  for (const row of rows) {
    if (row === last || fits()) break;
    if (!is(row, 'conn')) continue;
    row.hidden = true;
    const name = nameOf(row);
    if (name && alone(name)) name.hidden = true;
  }
  for (const row of [nameOf(last), rows.findLast((one) => is(one, 'end'))]) if (row && !fits()) row.hidden = true;
}

/** How many lines the boxes of a row's parts stand on: one below the middle of the first of a line begins the next. */
function linesOf(boxes) {
  let lines = 0;
  let middle = -Infinity;
  for (const box of boxes.filter(({ width }) => width).sort((a, b) => a.top - b.top)) {
    if (box.top < middle) continue;
    lines += 1;
    middle = (box.top + box.bottom) / 2;
  }
  return lines;
}

/**
 * Leaves out of the rows of a board of connections (boardConnection in
 * panel.js) what would need a line more and can be done without: the walks
 * between the rides of a way, of which the rides stay, and when a late train
 * was planned; and a dot with nothing after it on its line.
 */
function fitWays(rows) {
  const parts = (row, name) => [...row.querySelectorAll(name)];
  const dots = rows.flatMap((row) => parts(row, '.dot'));
  for (const row of rows) for (const part of parts(row, '.between, .plan, .dot')) part.hidden = false;
  for (const dot of dots) dot.style.visibility = '';
  // (all measured first, then all left out: a row at a time the page would be laid out anew for each)
  const boxes = (node) => [...node?.children ?? []].flatMap((part) => [...part.getClientRects()]);
  const long = rows.filter((row) => linesOf(boxes(row.querySelector('.way'))) > 1);
  for (const row of long) for (const walk of parts(row, '.between')) walk.hidden = true;
  const plans = rows.flatMap((row) => parts(row, '.plan'));
  const leave = (plan, out) => {
    plan.hidden = out;
    if (plan.nextElementSibling?.matches('.dot')) plan.nextElementSibling.hidden = out;
  };
  // (nor is it to break what it stands with: the stop and the time)
  const lines = (plan) => linesOf(boxes(plan.closest('.long, .small'))) + linesOf([...plan.parentElement.getClientRects()]);
  const counted = new Map(plans.map((plan) => [plan, lines(plan)]));
  for (const plan of plans) leave(plan, true);
  const room = plans.filter((plan) => lines(plan) === counted.get(plan));
  for (const plan of room) leave(plan, false);
  // (it keeps its place: without it the word after it could move up beside the one before, with nothing in between)
  const last = dots.filter((dot) => {
    let next = dot.nextElementSibling;
    while (next && !next.getClientRects().length) next = next.nextElementSibling;
    return !next || linesOf([dot, next].flatMap((part) => part.getClientRects()[0] ?? [])) > 1;
  });
  for (const dot of last) dot.style.visibility = 'hidden';
}

/**
 * Gives each block of a board in one column its share of the height: what
 * it has, where that is less than an even share, and the rest evenly to the
 * others. In columns they are even (style.css).
 */
function shareBoard() {
  const node = panelBody.querySelector('.board-blocks');
  if (!node) return;
  const blocks = [...node.children];
  for (const block of blocks) block.style.height = '';
  node.style.fontSize = '';
  if (node.classList.contains('columns') || blocks.length < 2) return;
  let free = node.clientHeight - blocks.reduce((sum, block) => sum + Number.parseFloat(getComputedStyle(block).marginTop), 0);
  // Each block needs at least its heading and its next departure. Where the
  // board has no room for that in each, its type gets smaller until it has.
  let least = leastOfBlocks(blocks);
  for (let fit = 1, tries = 0; tries < 4 && sumOf(least.values()) > free && fit > BOARD_LEAST_TYPE; tries++) {
    fit = Math.max(BOARD_LEAST_TYPE, fit * free / sumOf(least.values()));
    node.style.fontSize = `${fit}em`;
    least = leastOfBlocks(blocks);
  }
  // (without a height of their own they are as high as all they have: style.css)
  const has = new Map(blocks.map((block) => [block, block.offsetHeight]));
  let open = blocks;
  while (open.length) {
    const share = free / open.length;
    // (what has less than an even share keeps what it has, what needs more for its next departure gets that)
    const set = open.filter((block) => has.get(block) <= share || least.get(block) >= share);
    if (!set.length) {
      for (const block of open) block.style.height = `${share}px`;
      break;
    }
    for (const block of set) {
      const height = has.get(block) <= share ? has.get(block) : least.get(block);
      block.style.height = `${height}px`;
      free -= height;
    }
    open = open.filter((block) => !set.includes(block));
  }
}

/** How high each block of a board has to be for its heading and its next departure (all it has, where it has none). */
function leastOfBlocks(blocks) {
  return new Map(blocks.map((block) => {
    const next = block.querySelector('.board-rows > li:not(.day)');
    if (!next) return [block, block.offsetHeight];
    return [block, next.getBoundingClientRect().bottom - block.getBoundingClientRect().top + Number.parseFloat(getComputedStyle(block).paddingBottom)];
  }));
}

const sumOf = (values) => [...values].reduce((all, value) => all + value, 0);
// (the board's room changes with its share of the screen, and with the screen; and with it how many columns its blocks have)
new ResizeObserver(() => {
  if (state.board === null) return;
  if (state.extra.length && boardColumns(boardBlocks({}, state.extra).length) !== renderedColumns) showSelection();
  else {
    if (state.selection?.type === 'journeys') state.selection.fit = true;
    fitJourneysBoard();
  }
}).observe(panel);

// ---------- a board of several stops (#163) ----------

// Besides the stop that is open, a board shows up to BOARD_STOPS - 1 more
// (display.js): each in a block of its own, or in the list of the block
// before it, their departures together in the order they leave. Where one is
// added decides which: the button at the foot of the board adds a block, the
// one at a block's heading adds to its list. The address says what is on the
// board, so that it opens the same again and goes on a wall that way; a stop
// the timetable does not have (any more) stays in it and says so.

// A wide board puts its blocks side by side, in columns as wide as 22 of
// the type of a column (style.css), which is less than the board's where
// that is needed, but not less than BOARD_COLUMN_TYPE of it, nor 16 pixels.
const BOARD_COLUMN_TYPE = 0.6;
// (where its blocks have no room for their next departures, a board's type gets smaller, but not below this of its own: shareBoard)
const BOARD_LEAST_TYPE = 0.6;
// (an answer of api/departures with fewer departures than this has all of the next 24 hours: departures() in server/lib/timetable.js, least)
const BOARD_LEAST = 10;
const STOP_RETRY_MS = 10 * 60_000; // a stop of an address the timetable does not have is asked for again after this
// What is known of each further stop, by its path: { name, lat, lon, departures (the answer of api/departures), gone, askedAt }.
const boardStopData = new Map();
let renderedColumns = 1; // the columns of the board drawn last

/** Asks for what is not yet known of a further stop of the board, and for its departures. */
async function loadBoardStop(stop) {
  let known = boardStopData.get(stop.path);
  if (!known || known.lost || (known.gone && Date.now() - known.askedAt > STOP_RETRY_MS)) {
    const res = await askServer(`api/address?path=${encodeURIComponent(`stop/${stop.path}`)}`);
    // (no timetable yet: asked again with the next refresh)
    if (res.status === 503) return;
    if (!res.ok) {
      boardStopData.set(stop.path, { gone: true, askedAt: Date.now() });
      return;
    }
    const found = await res.json();
    known = { name: found.name, lat: found.lat, lon: found.lon, departures: null, gone: false };
    // (a stop that has moved a little, or has another name: the address says where it is now)
    if (!boardStopAt(stop, found.path.slice('stop/'.length), known)) return;
  }
  if (known.gone) return;
  // (now and then with its departures after those listed, as the open stop's, not with the first: for while the
  // connection is lost, #364)
  const later = Boolean(known.departures) && !(Date.now() - known.laterAt < LATER_MS);
  const res = await askServer(`api/departures?at=${placeAsked(known)}${later ? '&later=1' : ''}`);
  // (not found at its place: a timetable since has it elsewhere, or not; asked again where it is)
  if (res.status === 404) {
    known.departures = null;
    known.lost = true;
  } else if (res.ok) {
    const answer = await res.json();
    if (later) {
      known.laterAt = Date.now();
      answer.laterNow = answer.now;
    } else if (known.departures?.later) {
      answer.later = known.departures.later;
      answer.laterNow = known.departures.laterNow;
      // (as the open stop's, keepLater: those came without realtime data, which there are now)
      if (givenLive(answer) && !givenLive(known.departures)) delete known.laterAt;
    }
    known.departures = answer;
    // (one added from the search had the address the page wrote for it: now its own, #288)
    boardStopAt(stop, known.departures.path.slice('stop/'.length), known);
  }
}

/**
 * A further stop of the board under the address the server has for it, in
 * the address of the board as well; where that is a stop on the board
 * already, it is there once. False where it went for that.
 */
function boardStopAt(stop, path, known) {
  boardStopData.set(path, known);
  if (path === stop.path) return true;
  const twice = path === boardList()[0].path || state.extra.some((other) => other !== stop && other.path === path);
  if (twice) state.extra = state.extra.filter((other) => other !== stop);
  else stop.path = path;
  writeBoard();
  return !twice;
}

/**
 * Where the first stop of the address of a board is not in the timetable:
 * opens the board at the first further stop that is, its block first, and
 * keeps the one that is not in its list, so that it comes back with a later
 * timetable. False where the address has no further stop the timetable has.
 */
async function openNextStop(path) {
  const named = parseAddress(path);
  const board = readBoard(location.search);
  if (named?.type !== 'stop' || board === null) return false;
  const first = path.slice('stop/'.length);
  const stops = readStops(location.search, first);
  for (const stop of stops) {
    const res = await askServer(`api/address?path=${encodeURIComponent(`stop/${stop.path}`)}`);
    if (!res.ok) continue;
    const found = await res.json();
    // (the lists stay as the address has them, for when it is back)
    const rest = ledBy([{ path: first, joined: false }, ...stops], stop).slice(1);
    boardStopData.set(first, { gone: true, askedAt: Date.now() });
    history.replaceState(history.state, '', new URL(`${found.path}${boardQuery(location.search, board, rest)}`, document.baseURI));
    return openAddress();
  }
  return false;
}

/** Asks for the further stops of the board; a stop that does not answer keeps what it had. */
const loadBoardStops = () => Promise.allSettled(state.extra.map(loadBoardStop));

/** The stops of the board in its order, the open one first, each with what is known of it: [{ path, joined, known }]. */
function boardEntries(board) {
  return [
    { path: board.path.slice('stop/'.length), joined: false, known: { name: board.name, lat: board.lat, lon: board.lon, departures: board, gone: false } },
    ...state.extra.map((stop) => ({ ...stop, known: boardStopData.get(stop.path) ?? null })),
  ];
}

/** The name of a stop of the board; of one the timetable does not have, the words of its address. */
function nameOf(entry) {
  if (entry.known?.name) return entry.known.name;
  return wordsOf(entry.path.split(/[@/]/)[0]).replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
}

/**
 * The names of the stops of a block, in full and as a list of several
 * writes them after the first (shortNames): { full, short, rows }. Where two
 * have the same name (a stop on each side of the street), the heading counts
 * them, so that each minus says which; a row says where it leaves from, which
 * is the same name for both: where it goes says which side.
 */
function namesOf(block) {
  const names = block.map(nameOf);
  const apart = [...new Set(names)];
  const shorter = new Map(apart.map((name, i) => [name, apart.length > 1 ? shortNames(apart)[i] : name]));
  const counted = (name, i) => (names.indexOf(name) === names.lastIndexOf(name) ? '' : ` (${names.slice(0, i + 1).filter((other) => other === name).length})`);
  return {
    full: names.map((name, i) => name + counted(name, i)),
    short: names.map((name, i) => shorter.get(name) + counted(name, i)),
    rows: names.map((name) => shorter.get(name)),
  };
}

/**
 * Names as a list of several stops writes them after the first: without the
 * words they all begin with, but never without a word of their own, and
 * only where they stay apart.
 */
function shortNames(names) {
  const words = names.map((name) => name.split(' '));
  let shared = 0;
  while (words.every((each) => each.length > shared + 1 && each[shared] === words[0][shared])) shared++;
  const apart = (cut) => new Set(words.map((each) => each.slice(cut).join(' '))).size === words.length;
  while (shared > 0 && !apart(shared)) shared--;
  return words.map((each) => each.slice(shared).join(' '));
}

/**
 * The departures of the stops of one list in the order they leave: [{ dep, from }].
 * Each stop's answer ends somewhere (departures() in server/lib/timetable.js
 * sends only so many), so the list ends where the first of them does: past
 * that, a busy stop would seem to have nothing more.
 */
function mergedDepartures(entries, listOf = (entry) => entry.known.departures.departures) {
  // (listOf: the departures of a stop of the board, as they are to be shown: where the connection is lost, with those held for that)
  const lists = entries.filter((entry) => listOf(entry).length);
  // (an answer of fewer than BOARD_LEAST has all of the next 24 hours; one whose last departure has left is old, and is cut where it ends anyway)
  const cut = lists.map(listOf).filter((deps) => deps.length >= BOARD_LEAST).map((deps) => Math.max(...deps.map(leavesAt))).filter((last) => last >= now());
  const until = Math.min(Infinity, ...cut);
  return lists
    .flatMap((entry, order) => listOf(entry).map((dep) => ({ dep, from: entry, order })))
    .filter(({ dep }) => leavesAt(dep) <= until)
    .sort((a, b) => leavesAt(a.dep) - leavesAt(b.dep) || a.order - b.order);
}

/**
 * The heading of a block: the names of its stops, after the first without
 * what they all begin with. With the controls, a minus after each name takes
 * that stop away (once the board has several). Its name for a screen reader
 * is the names alone. A stop is added to the block at the foot (addStop).
 */
function blockHeading(block, index, tag, controls, total) {
  const { full: names, short } = namesOf(block);
  const control = (shape, label, focus, onclick, name) => el('button', { type: 'button', class: `board-control ${name}`, title: label, 'aria-label': label, data: { focus }, onclick }, [icon(shape)]);
  const parts = block.map((entry, i) => {
    // (after the first, a dot before each name: style.css)
    const name = i ? short[i] : names[i];
    // (right to left a name that ends in a full stop, "Bauernfeindstr.", keeps it: in the heading the dot between names and
    // the minus stand on its left)
    const whole = rightToLeft() && /[^\p{L}\p{N}]$/u.test(name) ? '\u200e' : '';
    if (!(controls && total > 1)) return el('span', { class: 'stop', text: `${name}${whole}` });
    // (its minus goes with its last letter: it stays on the line of the name it takes away)
    const letters = [...name];
    const minus = control(mdiMinusCircleOutline, t('board.remove', { stop: names[i] }), `remove:${entry.path}`, () => removeBoardStop(entry.path), 'remove');
    return el('span', { class: 'stop' }, [letters.slice(0, -1).join(''), el('span', { class: 'end' }, [`${letters.at(-1)}${whole}`, minus])]);
  });
  const heading = el(tag, { class: 'board-heading' }, parts);
  if (block.length > 1 || controls) heading.setAttribute('aria-label', formatList(names));
  return heading;
}

/** How many columns the blocks of a board stand in: as many as the board has room for, in type not too small (BOARD_COLUMN_TYPE). */
function boardColumns(blocks) {
  const size = Number.parseFloat(getComputedStyle(panelBody).fontSize) || 16;
  // (as the column's type is worked out in style.css: the board's width less its edges and the gaps, shared out, and 22 of the type in each)
  const type = (columns) => (panel.clientWidth - (0.6 + 1.2 * columns) * size) / columns / 22;
  for (let columns = blocks; columns > 1; columns--) if (type(columns) >= Math.max(16, BOARD_COLUMN_TYPE * size)) return columns;
  return 1;
}

/** Brings the stops of the board into view: the open one in the middle of the map, or all of them where there are several. */
function showBoardStops(first) {
  const places = [first, ...state.extra.map((stop) => boardStopData.get(stop.path))].filter((place) => place && !place.gone && Number.isFinite(place.lat));
  if (places.length < 2) map.jumpTo({ center: [first.lon, first.lat] });
  else showBoardPlaces(places);
}

/** Brings places into view, all of them, at once: the stops of a board, or both ends of connections. */
const showBoardPlaces = (places) => fitClear(places.flatMap(({ lat, lon }) => [lat, lon]), { maxZoom: SEARCH_ZOOM, duration: 0 });

/**
 * The map on these places as fitPoints has it, on a map that may have been
 * given another size just now, and clear of its credits and buttons as well
 * where there is room for that: beside the header card or below it, whichever
 * shows them larger; above a high sheet in the strip it leaves (freeMap).
 */
function fitClear(points, how) {
  // (the map takes its new size a moment after the board has opened or gone)
  const view = map.getContainer();
  if (view.clientWidth !== viewSize.x || view.clientHeight !== viewSize.y) map.resize();
  const { padding: free, fits, below, strip } = freeMap();
  const padding = strip ?? free;
  // (between cards that leave too little room it only has a margin, and more of one on a side would put the places under the card
  // across from that; beside a board there is one card at most)
  if (!fits && !strip && state.board === null) {
    fitPoints(points, { padding, ...how });
    return;
  }
  // (on a narrow map the credits lie across its foot until it is touched: no stop under them)
  const credits = map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.getBoundingClientRect();
  const edges = view.getBoundingClientRect();
  const foot = credits && credits.width > edges.width / 2 ? edges.bottom - credits.top + 8 : 0;
  // (nor under the map's buttons in their corner, where there is room for that)
  const buttons = Math.max(0, ...mapButtonBoxes().map((box) => edges.right - box.left + 20));
  const rooms = (below ? [padding, below] : [padding]).map((room) => ({
    ...room,
    bottom: room.top + foot < 0.8 * edges.height ? Math.max(room.bottom, foot) : room.bottom,
    right: room.left + buttons < 0.8 * edges.width ? Math.max(room.right, buttons) : room.right,
  }));
  // (a way from west to east is tiny in the strip beside the card, next to a board)
  const zooms = rooms.length > 1 ? rooms.map((room) => zoomFor(points, { maxZoom: LINE_ZOOM, ...how, padding: room })) : [];
  fitPoints(points, { ...how, padding: zooms[1] > zooms[0] + 0.05 ? rooms[1] : rooms[0] });
}

/** The stops of the board in its order, the open one first: [{ path, joined }]. */
function boardList() {
  const data = state.selection?.data;
  const first = data ? data.path.slice('stop/'.length) : here().slice('stop/'.length);
  return [{ path: first, joined: false }, ...state.extra.map((stop) => ({ ...stop }))];
}

/** Whether a stop on the map is one of the open board's: the one it is of, or a further one. */
function onBoard(station) {
  const open = state.selection?.type === 'station' && state.selection.data;
  if (!open || state.board === null) return false;
  const path = stopPathOf(station);
  return [open, ...state.extra.map((stop) => boardStopData.get(stop.path))].some((place) => place?.name && stopPathOf(place) === path);
}

/** Takes a stop out of the list of a board: the stop after it begins its block where it did. */
function without(list, at) {
  const [gone] = list.splice(at, 1);
  if (list[at] && !gone.joined) list[at].joined = false;
  if (list.length) list[0].joined = false;
  return list;
}

/**
 * Adds a stop of the search to the board: to the list of a block, or (null)
 * as a block of its own. One that is on the board already moves there.
 */
function addBoardStop(stop, block) {
  const list = boardList();
  // (one on the board already is known by its name and place: the board has the address of the server for it, #288)
  const at = list.findIndex((entry, k) => {
    const place = k === 0 ? state.selection?.data : boardStopData.get(entry.path);
    return place?.name && stopPathOf(place) === stopPathOf(stop);
  });
  const path = at >= 0 ? list[at].path : stopPathOf(stop).slice('stop/'.length);
  // (what the search knows of it, until its departures are there)
  if (!boardStopData.get(path)?.name) boardStopData.set(path, { name: stop.name, lat: stop.lat, lon: stop.lon, departures: null, gone: false });
  const blocks = boardBlocks(list[0], list.slice(1));
  const into = block === null ? null : blocks[block];
  // (in that list already: nothing to do)
  if (at >= 0 && into?.includes(list[at])) {
    focusBoard(`remove:${path}`);
    return;
  }
  const after = into?.at(-1) ?? null;
  if (at >= 0) without(list, at);
  if (after) list.splice(list.indexOf(after) + 1, 0, { path, joined: true });
  else list.push({ path, joined: false });
  usableFirst(list);
  applyBoardList(list, `remove:${path}`);
}

/** Takes a stop off the board; the keyboard focus goes to the minus of the stop after it. */
function removeBoardStop(path) {
  const list = boardList();
  const at = list.findIndex((entry) => entry.path === path);
  if (at < 0) return;
  const next = list[at + 1] ?? null;
  without(list, at);
  if (!usableFirst(list)) {
    closePanel();
    return;
  }
  // (one stop left: it has no minus, but the list button)
  applyBoardList(list, list.length < 2 ? 'merge:0' : `remove:${(next ?? list.at(-1)).path}`);
}

/**
 * Puts a stop the timetable has at the front of the list of a board, where
 * the first is none: the board is at its first stop. False where it has none.
 */
function usableFirst(list) {
  const current = boardList()[0].path;
  const usable = list.findIndex((entry) => entry.path === current || boardStopData.get(entry.path)?.name);
  if (usable < 0) return false;
  if (usable === 0) return true;
  list.splice(0, list.length, ...ledBy(list, list[usable]));
  return true;
}

/** Puts the board in this order: the address, the open stop where the first one has changed, and the board as it is now. */
function applyBoardList(list, focus) {
  const was = boardList()[0].path;
  if (list[0].path !== was) {
    // (the stop that was first stays known, if it is still on the board elsewhere)
    const data = state.selection?.data;
    if (data) boardStopData.set(was, { name: data.name, lat: data.lat, lon: data.lon, departures: data, gone: false });
    const first = boardStopData.get(list[0].path);
    state.selection = { type: 'station', id: null, data: first.departures ?? null, at: { name: first.name, lat: first.lat, lon: first.lon } };
    // (the lines chosen were of the stop that led)
    state.lines = [];
    // (in place of the address so far, not as a step back: then the title, which showAddress gives it without a step there)
    history.replaceState(history.state, '', new URL(`stop/${list[0].path}${location.search}`, document.baseURI));
    showAddress(`stop/${list[0].path}`, stopTitle(first.name, first.departures?.town));
  }
  state.extra = list.slice(1);
  writeBoard();
  focusNext = focus;
  askDraw();
  showSelection();
  if (state.selection?.data) showBoardStops(state.selection.data);
  // (with the departures of what is new on it, and of all others as they are now)
  loadSelection();
}

/** Moves the keyboard focus to a button of the board, by what it does (data-focus). */
function focusBoard(key) {
  const node = [...panel.querySelectorAll('[data-focus]')].find((each) => each.dataset.focus === key);
  (node ?? panel).focus({ preventScroll: true });
}

/** Opens the search to add a stop to the board: to the list of a block, or (null) as a block of its own. */
function startAdding(block) {
  const list = boardList();
  const into = block === null ? null : boardBlocks(list[0], list.slice(1))[block];
  const first = into && (block === 0 ? state.selection?.data?.name : nameOf({ ...into[0], known: boardStopData.get(into[0].path) ?? null }));
  startSearchMode({ block }, block === null ? t('board.addTitle') : t('board.mergeTitle', { stop: first }));
}

/**
 * Has the search of the card look for one stop, for what `text` says above
 * what it finds: to add it to the board ({ block }).
 */
function startSearchMode(adding, text) {
  state.adding = adding;
  const mode = $('search-mode');
  mode.textContent = text;
  mode.hidden = false;
  labelSearch(t('search.stop'));
  searchResults.setAttribute('aria-labelledby', 'search-mode');
  document.documentElement.dataset.adding = '';
  $('controls').classList.add('searching');
  searchField.value = '';
  searchField.focus();
  runSearch();
}

/** Ends what the search looked for one stop for (startSearchMode), if it did: what it was, or null. */
function endAdding() {
  const adding = state.adding;
  if (!adding) return null;
  state.adding = null;
  $('search-mode').hidden = true;
  labelSearch(t('search.label'));
  searchResults.removeAttribute('aria-labelledby');
  delete document.documentElement.dataset.adding;
  return adding;
}

// The grip in the middle of the edge: dragged, the edge follows it; from
// the keyboard the arrows move it. Where the board takes as much as it may
// beside the map, the next step is all of the screen, and from there back.
{
  let drag = null; // the pointer that holds the grip
  sheetHandle.addEventListener('pointerdown', (event) => {
    if (state.board === null || !event.isPrimary || event.button !== 0) return;
    drag = event.pointerId;
    sheetHandle.setPointerCapture(drag);
    panel.classList.add('dragging');
  });
  sheetHandle.addEventListener('pointermove', (event) => {
    if (event.pointerId !== drag) return;
    // (the board lies on the left of the map where the page reads right to left)
    const across = rightToLeft() ? event.clientX / innerWidth : 1 - event.clientX / innerWidth;
    const share = boardShare(100 * (upright.matches ? 1 - event.clientY / innerHeight : across));
    if (share !== state.board) setBoard(share, false);
  });
  const end = (event) => {
    if (event.pointerId !== drag) return;
    drag = null;
    panel.classList.remove('dragging');
    writeBoard();
    letGo();
  };
  sheetHandle.addEventListener('pointerup', end);
  sheetHandle.addEventListener('pointercancel', end);
  sheetHandle.addEventListener('keydown', (event) => {
    // (the arrow towards the map makes the board larger: to the right where it lies on the left)
    const towardsMap = rightToLeft() && !upright.matches ? -5 : 5;
    const by = { ArrowLeft: towardsMap, ArrowUp: 5, ArrowRight: -towardsMap, ArrowDown: -5 }[event.key];
    if (state.board === null || !by) return;
    event.preventDefault();
    const larger = by > 0;
    const next = state.board === 100 ? (larger ? 100 : BOARD_MAX) : state.board === BOARD_MAX && larger ? 100 : boardShare(state.board + by);
    if (next !== state.board) setBoard(next);
  });
}

// ---------- data loading ----------

let pollTimer = null;
let pollSeq = 0;
// (how many tries in a row the map's answer has not come: see retryIn)
let mapTries = 0;
let stationSeq = 0;

// What the server covers and how to show it: the area and its name, the map
// section to start with, the map behind it and the time zone. It does not
// change while the server runs, so it is asked for until it has answered once.
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

// Where the links to the software lead: to its README in the language of the
// page where there is one of its own (READMES), else to the main one, which a
// phone shows only below a list of the files of the repository unless the
// address asks for it.
function readmeOf(homepage) {
  const language = document.documentElement.lang;
  return READMES.includes(language) ? `${homepage}/blob/main/README.${language}.md` : `${homepage}#readme`;
}

/**
 * What is running, for the credits: the name with a link to where it comes
 * from and the version, "edge" together with its commit. If the server knows
 * of a newer release, a marker follows that leads to the release notes.
 * @param about the answer of api/status, or null if there was none
 */
function versionCredit(about) {
  if (typeof about?.version !== 'string' || typeof about.homepage !== 'string') return '';
  const version = about.version === 'edge' && about.commit ? `edge · ${about.commit.slice(0, 7)}` : about.version;
  const credit = `<a href="${escapeHtml(readmeOf(about.homepage))}" target="_blank" rel="noopener">${APP_NAME}</a> ${escapeHtml(version)}`;
  if (!about.update) return credit;
  const note = escapeHtml(t('update.available', { version: about.update.version }));
  return `${credit} <a class="update" href="${escapeHtml(about.update.url)}" title="${note}" target="_blank" rel="noopener">↑ ${escapeHtml(about.update.version)}</a>`;
}

// The answer of api/area, and the server's clock as kept with it last (holdArea).
let areaAnswer = null;
let heldClock = null;

/**
 * @returns nothing once the map shows the area. An instance without an area
 *   does not know what it covers before it has a timetable: then what the
 *   server says of how far it has got, as it does where vehicles are asked for.
 */
async function loadArea() {
  // (api/status says which version runs; the map does without it if need be)
  const [res, about] = await Promise.all([askServer('api/area'), askServer('api/status').then((status) => (status.ok ? status.json() : null)).catch(() => null)]);
  // (and that is the version the page runs, see "a new version")
  if (about && runningVersion === null) runningVersion = versionOf(about);
  if (res.status === 503) return res.json();
  if (!res.ok) throw new Error(`api/area: HTTP ${res.status}`);
  const area = await res.json();
  if (state.areaKnown) return; // asked twice at the same time
  // (kept for a start without a connection, with the server's clock beside the phone's, see "a start without a connection")
  areaAnswer = area;
  holdArea(area, state.clockOffset);
  heldClock = state.clockOffset;
  showArea(area, about);
  state.areaKnown = true;
}

/**
 * Shows the area: its name and times, and the map at it with its style and
 * credits. As the server answers (loadArea); and at a start without a
 * connection as the page holds it (startHeld), so that the map draws its
 * streets before the server answers, from what the browser and the service
 * worker keep (#366). Shown again as the server answers, it leaves the map
 * where it is, and its style and credits as they are where the style is the
 * same: the credits name the version of the software only from the next
 * start then.
 * @param about the answer of api/status, or null where there is none (held)
 */
function showArea(area, about) {
  const again = state.areaShown;
  // (the last day connections can be asked for, #470)
  state.validUntil = about?.timetable?.validUntil ?? null;
  // Returning visitors get the section they last looked at.
  const saved = loadSetting('view', null);

  setTimeZone(area.timeZone);
  $('area-name').textContent = area.name;
  // What the server wrote into the page before it sent it (server/lib/page.js),
  // now in the visitor's language: the operator's own title and description
  // where they have them for that language, else the page's.
  const page = pageTexts(area.name, undefined, area.siteName);
  pageTitle = area.siteTitle[language] ?? page.title;
  siteName = area.siteName;
  // (at the address of a stop or a line, the page keeps the title and the description of what it names, unless they are in
  // another language than the one chosen here: then the page's own, and the title of what is open once it is there, see
  // showAddress; of the details opened with the answer the page was sent with, which it titled before it knew the name of
  // the instance, now, see takeSent)
  if (!here() || sentInAnother()) {
    const open = state.selection;
    document.title = withPlainMarks(here() && open?.data && !open.left && open.path === here() ? detailsTitle(open) : pageTitle);
    document.querySelector('meta[name="description"]').content = withPlainMarks(area.siteDescription[language] ?? page.description);
  }

  const [south, west, north, east] = area.bbox;
  // Lines are followed beyond the area, so the map reaches well beyond it too
  // (but not beyond the latitudes a web map has).
  const limit = [Math.max(south - 6, -85), west - 9, Math.min(north + 6, 85), east + 9];
  map.setMaxBounds([[limit[1], limit[0]], [limit[3], limit[2]]]);
  const usable = saved && [saved.lat, saved.lon, saved.zoom].every(Number.isFinite)
    && saved.lat >= limit[0] && saved.lon >= limit[1] && saved.lat <= limit[2] && saved.lon <= limit[3];
  // (at once: gliding there from the placeholder would show nothing, and the vehicles are asked for right after; shown
  // again, where it is)
  if (!again) {
    state.viewAsked = OPENED_AS_DISPLAY && Boolean(usable);
    if (usable) map.jumpTo({ center: [saved.lon, saved.lat], zoom: saved.zoom });
    else map.fitBounds([[area.view[1], area.view[0]], [area.view[3], area.view[2]]], { animate: false });
  }

  // Which map, and whom to name for the data, are settings of the server. A
  // style names its sources itself; what the server adds for the map and for
  // the data is HTML and may contain links. (Not set again where it is the
  // same: shown again, as the server answers.)
  setMapStyle(area);
  mayTurn(Boolean(area.styleUrl));
  // (its files, once it has drawn with them, for the service worker to keep: see sayMapFiles)
  if (area.styleUrl && !mapStyled) {
    mapStyled = true;
    map.on('idle', sayMapFiles);
  }
  // A style may name icons its own set lacks: OpenFreeMap's names that of a
  // place after its kind and has none for some kinds, such as sports_centre,
  // office or recycling. Such a place gets the style's plain circle, in the
  // colour of its other icons, instead of no icon and a warning; in a style
  // without one, an empty image, which ends the warning. (MapLibre asks
  // before it warns, once for each name.)
  map.setMissingStyleImageResolver((id) => {
    if (map.hasImage(id)) return;
    const plain = ['circle_11', 'circle', 'dot_9'].map((name) => map.getImage(name)).find(Boolean);
    if (plain) map.addImage(id, plain.data, { pixelRatio: plain.pixelRatio, sdf: plain.sdf });
    else map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) });
  });
  // The version goes into one credit with the data: MapLibre puts the credits
  // in the order of their length, and this way the version is always the last
  // thing in the corner, with a marker or without.
  // (the words kept whole among the Latin names of the credits, its colon at their end: the map's corner stays left to right)
  const dataSaid = rightToLeft() ? `<bdi>${escapeHtml(t('attribution.data'))}</bdi>` : t('attribution.data');
  const data = [`${dataSaid} ${area.attribution.data}`, versionCredit(about)].filter(Boolean).join(' | ');
  const credits = [area.attribution.map, data].filter(Boolean);
  // (where a board takes all of the screen, it names the data itself: the map is not there)
  boardCredits = `${dataSaid} ${area.attribution.data}`;
  // (the credits first: of the controls in a bottom corner, the one added last is on top; once)
  if (!again) {
    map.addControl(new AttributionControl({ customAttribution: credits }), 'bottom-right');
    map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
    // (a browser tells where it is to pages with HTTPS only)
    if (window.isSecureContext && navigator.geolocation) map.addControl(locateControl, 'bottom-right');
    // (not every browser lets a page have the whole screen: an iPhone does not)
    if (document.fullscreenEnabled) map.addControl(fullscreenControl, 'bottom-right');
    // (on top of all, where it comes and goes without moving the others)
    map.addControl(northControl, 'bottom-right');
  }
  // (details may be open already, from the address)
  clearMapButtons();
  // (and the one tip, where it waited for these buttons: still about the departures of a stop)
  if (tipWaiting && state.selection?.type === 'station' && !panel.hidden) offerTip();
  state.outline = area.outline;
  state.bbox = area.bbox;
  askDraw();
  // What "how it works" ends with: the software by its name, as in the credits, with the way to its source.
  if (typeof about?.homepage === 'string') {
    const [before, after] = t('about.source').split('{software}');
    $('about-source').replaceChildren(before, el('a', { href: readmeOf(about.homepage), target: '_blank', rel: 'noopener', text: APP_NAME }), after);
    $('about-source').hidden = false;
  }
  state.areaShown = true;
}

// (the style of the map as it was set last: its address, or that of its raster tiles; whether the map was set up first from
// the area as held; and how often since, and when last, it was set up anew, see poll)
let mapStyleShown = null;
let mapHeld = false;
let mapRetries = 0;
let mapRetriedAt = 0;
// (how often at most the map is set up anew where a part of its setup failed after the area came, and how long apart)
const MAP_RETRIES = 5;
const MAP_RETRY_MS = 60_000;

/**
 * Gives the map the style of the area. Not again where it has it, as when
 * the area is shown again; but anew, whole, where a part of it failed: a style
 * the same as before would leave a failed part as it was, and one that did
 * not load would hold the next up, which MapLibre waits for, so it goes first.
 */
function setMapStyle(area) {
  if ((area.styleUrl ?? area.tileUrl) === mapStyleShown && !mapUnset) return;
  if (mapUnset) map.setStyle(null);
  mapUnset = false;
  mapStyleShown = area.styleUrl ?? area.tileUrl;
  map.setStyle(area.styleUrl ?? rasterStyle(area.tileUrl), { transformStyle: (previous, next) => withoutStyleStops(localizedStyle(next)) });
}

// Stations are only drawn zoomed in, so they are only loaded then.
async function loadStations() {
  const bounds = map.getBounds();
  if (map.getZoom() < STATION_ZOOM || (state.stationsLoaded && boxCovers(state.stationsLoaded, bounds))) return;
  const box = boxAround(bounds, STATION_MARGIN);
  const seq = ++stationSeq;
  try {
    const res = await askServer(`api/stations?bbox=${boxQuery(box)}`);
    if (!res.ok || seq !== stationSeq) return;
    state.stations = await res.json();
    state.stationsLoaded = box;
    draw();
  } catch (err) {
    // tried again when the map moves or with the next poll
    console.warn('stations not loaded:', err);
  }
}

async function poll() {
  clearTimeout(pollTimer);
  // (while the connection is lost and the open details try it, theirs goes first, the smaller question and the one
  // looked at: the map's follows their answer, which asks it, #365)
  if (detailsFirst()) {
    if (!document.hidden) pollTimer = setTimeout(poll, POLL_MS);
    return;
  }
  const seq = ++pollSeq;
  const begun = Date.now();
  let delay = POLL_MS;
  try {
    // (without an area the server cannot say what it covers before it has a timetable)
    const waiting = state.areaKnown ? null : await loadArea();
    // (meanwhile the map at the area as held, #366)
    if (waiting && !state.areaShown) showHeldArea();
    const request = { box: boxAround(map.getBounds(), VEHICLE_MARGIN), detail: detailWanted(), zoom: zoomAsked() };
    const res = waiting ? { status: 503 } : await askServer(`api/vehicles?bbox=${boxQuery(request.box)}&detail=${request.detail}&zoom=${request.zoom}${modesQuery()}${pickedQuery()}`);
    const data = waiting ?? await res.json();
    // The map was moved meanwhile and a newer request is under way.
    if (seq !== pollSeq) return;
    if (res.status === 503) {
      // The server has no timetable yet. Its own message is English and meant
      // for operators; visitors get a text chosen by the state and step.
      state.online = false;
      state.polled = true;
      // (a connection, to a server that has no timetable yet: not lost; what was said of a loss, emptied unread)
      state.lost = false;
      $('status-said').textContent = '';
      showBanner(loadingText(data), true);
      $('status').dataset.state = data.state === 'error' ? 'error' : 'schedule';
      // (while it loads it, the map's banner says what the server does; the card's band only that there is none)
      $('status-text').textContent = data.state === 'error' ? t('status.noTimetable') : '';
      delay = RETRY_LOADING_MS;
      mapTries = 0;
      detailTries = 0;
    } else if (res.ok) {
      mapTries = 0;
      detailTries = 0;
      showBanner(null);
      // (emptied, which is not read out: said again only as the connection goes again)
      state.lost = false;
      $('status-said').textContent = '';
      // (open details that showed their delays as current, or not, before this answer, by the clock as it was: anew where that has changed)
      const wasLive = realtimeState() === 'live';
      const offset = data.now - Date.now() / 1000;
      // The server clock arrives with up to ~1 s of jitter; follow it slowly so vehicles do not twitch.
      state.clockOffset = state.vehicles.size ? state.clockOffset * 0.8 + offset * 0.2 : offset;
      // (kept anew where it has moved: see "a start without a connection")
      if (areaAnswer && (heldClock === null || Math.abs(state.clockOffset - heldClock) > 2)) {
        heldClock = state.clockOffset;
        holdArea(areaAnswer, heldClock);
      }
      state.realtimeAt = data.realtime;
      // (the first answer, or the first one again after the server or the connection was away)
      if (!state.online) startAsking();
      // (once there is a timetable to look in)
      // (the details of its address, which the page opened with the answer it was sent with: the map on them now that it is
      // there, where they are still open; what was opened from them meanwhile stays as it is, see takeSent)
      if (state.sentOpened) {
        state.sentOpened = false;
        const open = state.selection;
        if (open?.unplaced && !open.left && open.path === here()) placeSent(open);
        offerLanguage();
      }
      if (!state.addressOpened) {
        state.addressOpened = true;
        // (where details at this address are open already and answer, as a row tapped before this answer opened them: not
        // again, nor restored as without a connection, which the page did not know it had until now)
        const open = state.selection;
        const opened = open?.loaded && !open.failing && open.path === here();
        (opened ? Promise.resolve(true) : openAddress(true)).then((done) => {
          if (!done) state.addressOpened = false;
          else offerLanguage();
        }).catch((err) => {
          console.warn('address not opened:', err);
          state.addressOpened = false;
        });
      }
      // (the server has fetched the feed: from now on, without current data, there is an outage to say)
      if (data.realtime !== null) state.hadRealtime = true;
      state.saidOutage = realtimeState() === 'outage';
      if (wasLive !== (realtimeState() === 'live') && state.selection?.data && !state.selection.left && !panel.hidden) showSelection();
      state.counts = data.counts;
      state.kinds = data.kinds ?? null;
      state.loaded = request;
      // (zoomed out, an instance with very many vehicles shows a share of them: "How it works" says so from then on)
      state.thinned = Object.keys(data.thinned).length > 0;
      if (state.thinned) $('about-thinned').hidden = false;
      const list = Array.isArray(data.vehicles) ? data.vehicles : fromColumns(data);
      state.many = list.length > MANY[state.many ? 1 : 0];
      applyVehicles(list);
      // (back after a failure, or a hang the browser does not call offline: open details asked at once, unless they are
      // being asked or an address is to open; see "a connection lost". So are those given without the realtime data that
      // this answer has, #462)
      const selection = state.selection;
      const back = !state.online && !state.addressPending && (selection?.failing || !selection?.loaded);
      const due = delaysDue(selection) && !selection.left;
      if (selection && !selection.asking && (back || due)) setTimeout(loadSelection);
      setTimeout(renewSaved);
      state.online = true;
      state.polled = true;
      // (a part of the map's setup that failed after the area came, as a style still on its way then at a start without a
      // connection: set up anew, a few times at most, a minute apart, #366)
      if (mapUnset && mapHeld && areaAnswer && mapRetries < MAP_RETRIES && !(Date.now() - mapRetriedAt < MAP_RETRY_MS)) {
        mapRetries += 1;
        mapRetriedAt = Date.now();
        setMapStyle(areaAnswer);
      }
      // (the server answers again: an address that could not be opened without it, now, once: see "a connection lost")
      if (state.addressPending) openPending();
      updateStatus();
      loadStations();
      // The first answer usually predates the server's first realtime fetch.
      state.scheduleOnly = data.realtime === null ? state.scheduleOnly + 1 : 0;
      if (data.realtime === null && state.scheduleOnly <= QUICK_RETRIES) delay = RETRY_NO_REALTIME_MS;
      // (asked for before it was known how many there are: again at once, in the form that fits their number)
      if (request.detail !== detailWanted() && request.zoom === zoomAsked()) delay = 0;
    } else {
      throw new Error(`HTTP ${res.status}`);
    }
  } catch (err) {
    if (seq !== pollSeq) return;
    // Not only a failed request ends up here but any error in the code above.
    console.warn('poll failed:', err);
    // (open details say it at once, as the card does, not after a question of their own that may hang: see "a connection lost")
    // (not the list of the connections kept, which is no answer: the card says it)
    const answered = state.selection && state.selection.type !== 'saved' ? state.selection : null;
    if (state.online && answered?.loaded && !panel.hidden && !answered.failing && !answered.left) disconnected(answered);
    const went = !state.lost;
    state.lost = true;
    state.online = false;
    state.polled = true;
    $('status').dataset.state = 'error';
    $('status-text').textContent = t('status.noConnection');
    // (the card says it, and the map goes on with what it has, not covered by a banner that says it too, #382; a screen
    // reader hears it once as it goes, politely: not where open details say it themselves, nor again when they close)
    if (went && (panel.hidden || !answered)) $('status-said').textContent = t('status.noConnection');
    // (what the server said as it loaded its timetable is not known to hold any more: the card says what does)
    if (state.bannerOfServer) showBanner(null);
    // (no area yet: the map at the area as held meanwhile, #366)
    if (!state.areaShown) showHeldArea();
    // (a screen on a wall that comes on just then: its board says it, not the map beside it alone, and opens once there is an answer)
    if (FIXED && here() && !state.addressOpened && !state.selection && readBoard(location.search) !== null) {
      state.addressOpened = true;
      addressLost(here(), true);
    }
    // (tried again sooner while it fails, #365: by the open details first, which would try only at their next refresh
    // otherwise, while the map's question waits for theirs)
    delay = retryIn(begun, ++mapTries);
    const open = state.selection;
    if (open?.failing && !open.left && !open.asking && !document.hidden) {
      open.unanswered = true;
      clearTimeout(panelTimer);
      panelTimer = setTimeout(loadSelection, delay);
    }
  }
  if (!document.hidden) pollTimer = setTimeout(poll, delay);
}

/**
 * Whether the map's question waits for the open details' (#365): while the
 * connection is lost, where they try it, as their last try got no answer at
 * all, with a question under way or one not long ago, as they try again
 * sooner than the map would. An answer of theirs, whatever it says, lets the
 * map's question go at once.
 */
function detailsFirst() {
  const open = state.selection;
  return connectionLost() && Boolean(open?.failing && open.unanswered) && !open.left && (Boolean(open.asking) || Date.now() - open.askedAt < DETAILS_FIRST_MS);
}

// After moving the map: reload at once if the new section is not covered by
// what was loaded, needs the other level of detail, or was thinned out for
// another zoom.
let moveTimer = null;
map.on('moveend', () => {
  if (!state.areaShown) return; // still the placeholder view
  const center = map.getCenter();
  saveSetting('view', { lat: center.lat, lon: center.lng, zoom: map.getZoom() });
  clearTimeout(moveTimer);
  if (!state.loaded) return; // the first poll has not happened yet
  if (state.loaded.detail !== detailWanted() || (state.thinned && state.loaded.zoom !== zoomAsked()) || !boxCovers(state.loaded.box, map.getBounds())) moveTimer = setTimeout(poll, MOVE_SETTLE_MS);
  else loadStations();
});

// A hidden tab stops polling, which in turn lets the server pause its realtime downloads.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  startAsking();
  // (the details first, whose answer the map's question waits for while the connection is lost: see poll)
  loadSelection();
  poll();
});
window.addEventListener('online', poll);

// ---------- display mode ----------

// A display comes from its address alone (display.js). The page makes one at
// "As a wall screen", at the foot of the settings: it opens again as a screen
// on a wall, with what is set here in its address. While a display that is
// not fixed shows, the button with the eye in the title row brings the
// controls back, as the button at the foot does on a fixed one (startFixed).
const displayButton = $('display-toggle');
displayButton.addEventListener('click', leaveDisplay);
$('wall-start').addEventListener('click', () => {
  const { selection } = state;
  const connections = selection?.type === 'journeys' && !selection.left ? selection : null;
  // (from where the visitor is to where they walk, which the wall cannot find: its address says how long, not from where, as it may be passed on)
  const mine = connections?.data && placeOf(connections) ? homeStart(fromHere(connections), now()) : null;
  const list = connections && (mine ?? { path: here(), home: null });
  // (with the path: the stop or the line that is open stays in it; a query alone would be taken from the base of the page, where the instance is)
  location.href = `${new URL(list?.path ?? here(), document.baseURI).pathname}${displaySearch(true, list)}`;
});

/**
 * The query of an address for what is shown, as a display.
 * @param list the connections that are open as it becomes one (#438), with the
 *   minutes to their stop as `home`: they fill the screen where they are no
 *   board, and are asked for as here, which else only the browser knows
 */
function displaySearch(fixed, list = null) {
  const center = map.getCenter();
  const { selection } = state;
  // (the map goes to the ways of connections unless the rider has moved it, fitList: where it is then is not said, as it may be
  // another place on another screen; nor by a wall whose connections are not there yet, unless its address says so)
  const follows = selection ? selection.type === 'journeys' && !selection.left && !selection.kept : Boolean(state.display) && !state.viewAsked && parseAddress(here())?.type === 'journeys';
  const connections = ASKED?.settings ?? (list ? { change: state.change, pace: state.pace, walk: state.walk, without: leftOut(), home: list.home || null } : {});
  const settings = {
    view: follows ? null : { lat: center.lat, lon: center.lng, zoom: map.getZoom() },
    theme: state.theme,
    colorBy: state.colorBy,
    flags: state.flags,
    hiddenModes: MODES.filter((mode) => !state.enabled.has(mode)),
    times: state.times,
    clock: state.clock,
    change: connections.change ?? null,
    pace: connections.pace ?? null,
    walk: connections.walk ?? null,
    without: connections.without ?? [],
    home: connections.home ?? null,
  };
  return displayQuery({ fixed, language, board: state.board ?? (list ? 100 : null), stops: state.extra, lines: state.lines, when: whenHere(), settings }, MODES);
}

/** Puts what is shown into the address, in place of the address so far: the page is not loaded again. */
function writeAddress() {
  if (!state.areaKnown) return;
  // (with the path, as above)
  history.replaceState(history.state, '', `${location.pathname}${displaySearch(FIXED)}`);
}

/** Marks the page as a display, for the style sheet. */
function showDisplay() {
  if (state.display) document.documentElement.dataset.display = FIXED ? 'fixed' : '';
}

/**
 * Brings the controls back. What is set came with the address and not from
 * this browser: the page with its controls starts afresh, with what is stored
 * here, and with the board that is open.
 */
function leaveDisplay() {
  location.search = boardQuery(ASKED.language ? `?lang=${encodeURIComponent(ASKED.language)}` : '', state.board, state.extra, state.lines, whenHere());
}

/**
 * What a display on a wall does besides showing the map: nobody operates it,
 * so it looks after itself. And it shows the way out to whoever touches it
 * after all: the button in the corner is gone there.
 */
function startFixed() {
  const leave = $('display-leave');
  let leaveTimer = null;
  const showLeave = () => {
    leave.hidden = false;
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => { leave.hidden = true; }, DISPLAY_LEAVE_MS);
  };
  document.addEventListener('pointerdown', showLeave);
  document.addEventListener('keydown', showLeave);
  leave.addEventListener('click', leaveDisplay);

  // The screen stays on where the browser lets a page ask for that; the
  // browser takes it back whenever the page is hidden.
  const keepAwake = () => navigator.wakeLock?.request('screen').catch(() => {});
  keepAwake();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) keepAwake();
  });
  // (nobody reloads it: it does so itself once the server runs another version, see "a new version")
}

// ---------- a new version ----------

// A page that is open while the server is updated runs the old version until
// it is loaded again: a tab left open, a phone that brings its tab back
// without loading it, the installed app, a screen on a wall. And what it
// loads later, such as the thread of the search, is of the new version and
// may not fit the old. So the page asks which version the server runs, as it
// comes into view and every few minutes while it is in view. Once that has
// changed it loads itself again at a moment nobody is using it: as it comes
// into view, after a while without a touch, a click or a key, and on a screen
// on a wall at once. What is open stays, as it is in the address, and so do
// the settings and the map, which the browser keeps; an open trip and what
// was typed into the search go.

// The version of the page's files, as the server sent the page with it (#363):
// a page that starts from the service worker's cache is of the version kept
// there, which need not be the one the server runs by then.
let runningVersion = document.querySelector('meta[name="netnou-page-version"]')?.content ?? null;
let newVersion = false; // the server runs another one by now
let lastInput = Date.now(); // when the page was last touched, clicked or typed into
for (const type of ['pointerdown', 'keydown', 'wheel']) addEventListener(type, () => { lastInput = Date.now(); }, { capture: true, passive: true });

/** The version of the page's files that the server runs, of an answer of api/status. */
const versionOf = (about) => about.pageVersion ?? null;

/** Asks which version the server runs. True if it is another than the page's. */
async function checkVersion() {
  try {
    const res = await askServer('api/status');
    if (!res.ok) return newVersion;
    const version = versionOf(await res.json());
    if (version === null) return newVersion;
    if (runningVersion === null) runningVersion = version;
    else if (version !== runningVersion) newVersion = true;
  } catch {
    // no connection: the next check will tell
  }
  return newVersion;
}

/** Loads the page again where the server runs another version and nobody is using the page. */
function reloadIfIdle() {
  if (newVersion && !document.hidden && (FIXED || Date.now() - lastInput >= IDLE_RELOAD_MS)) location.reload();
}

setInterval(async () => {
  if (document.hidden) return;
  await checkVersion();
  reloadIfIdle();
}, VERSION_CHECK_MS);
// (when it comes into view, nobody has begun to use it yet)
document.addEventListener('visibilitychange', async () => {
  if (!document.hidden && (await checkVersion())) location.reload();
});
// (a page in use is loaded again as soon as it is left alone for a while: this costs no request)
setInterval(reloadIfIdle, 15_000);

// ---------- full screen ----------

// The whole screen for the page: a button in the corner of the map, with the
// zoom buttons. Its icon is one of the page's own, MapLibre's style sheet has none.
const fullscreenButton = el('button', { type: 'button', onclick: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}) });
/** For map.addControl: the button as a group of its own, like the zoom buttons. */
const fullscreenControl = {
  onAdd: () => el('div', { class: 'maplibregl-ctrl maplibregl-ctrl-group own-icon' }, [fullscreenButton]),
  onRemove: () => fullscreenButton.parentNode.remove(),
};
/** Brings the button in line with whether the page has the whole screen. */
function showFullscreen() {
  const on = Boolean(document.fullscreenElement);
  const label = on ? t('map.fullscreenExit') : t('map.fullscreen');
  fullscreenButton.title = label;
  fullscreenButton.setAttribute('aria-label', label);
  fullscreenButton.replaceChildren(icon(on ? mdiFullscreenExit : mdiFullscreen));
}
// (the browser tells: Escape leaves it too, and no click of the button's is behind that)
document.addEventListener('fullscreenchange', showFullscreen);
showFullscreen();

function init() {
  // The lists have a column for the time, as wide as the language writes it (14:05 or 12:05 PM).
  const hours = Array.from({ length: 24 }, (_, hour) => formatTime(hour * 3600));
  document.documentElement.style.setProperty('--time-chars', Math.max(...hours.map((text) => text.length)));
  // (and one for the planned time beside a delay, which leaves out "PM" and the like, see clockOf in panel.js)
  document.documentElement.style.setProperty('--clock-chars', Math.max(...hours.map((text) => clockOf(text).length)));
  // (and one for the minutes until a departure leaves, up to an hour, and the time of day in their place beyond it)
  const minutes = [t('departures.now'), t('departures.minutes', { count: MINUTES_MAX }), ...hours];
  document.documentElement.style.setProperty('--minutes-chars', Math.max(...minutes.map((text) => withoutIsolates(text).length)));
  buildControls();
  // (the map measured before anything is put on it: the details of the page's address below are placed by its size, as
  // the one tip above their sheet)
  resizeCanvas();
  // (the details of the page's address, with the answer the page was sent with; or, at a start without a connection, with
  // what the page holds of them, see "a start without a connection")
  takeSent();
  if (KEPT) startHeld().finally(recallHeld);
  else setTimeout(recallHeld, 2000);
  // (the header card is what this visitor gets now; where the page came that way, first.js has shown it already)
  document.documentElement.dataset.controls = 'shown';
  // (and what was typed into it before this script had arrived is looked for)
  if (searchField.value) runSearch();
  nextFrame();
  setInterval(updateStatus, 1000);
  setInterval(tickTimes, 1000);
  setInterval(showSaved, 1000);
  showDisplay();
  if (FIXED) startFixed();
  poll();
  // Makes the page installable as an app and lets it start offline (see sw.js).
  navigator.serviceWorker?.register('sw.js').catch((err) => console.warn('service worker not registered:', err));
  // (the page tells it which version it is, at the start and when another one takes it over, as after the first visit: its files come
  // from that version, see sw.js, also where the service worker could not tell it from the page as it came; and which language it is
  // in, whose texts the service worker keeps for a start without a connection)
  const sayVersion = () => navigator.serviceWorker.controller?.postMessage({ pageVersion: runningVersion, language });
  if (navigator.serviceWorker) {
    sayVersion();
    navigator.serviceWorker.addEventListener('controllerchange', sayVersion);
    navigator.serviceWorker.addEventListener('controllerchange', sayMapFiles);
  }
}

// (whether the map has a style of the server's, and which service worker the page has told which files of it it fetched)
let mapStyled = false;
let mapFilesTold = null;

/**
 * Tells the service worker which files of other servers the page fetched,
 * once the map has drawn with its style: of them it keeps those the map needs
 * to start (sw.js, "the map", #366), also where it did not serve them itself,
 * as at the first visit, before it took over. Once to each service worker
 * that serves the page: one that takes over from an older one, as at the
 * first visit after an update, is told as well.
 */
function sayMapFiles() {
  const worker = navigator.serviceWorker?.controller;
  if (!worker || worker === mapFilesTold || !mapStyled || !map.loaded()) return;
  mapFilesTold = worker;
  worker.postMessage({ mapFiles: performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => !name.startsWith(`${location.origin}/`)) });
}

init();
