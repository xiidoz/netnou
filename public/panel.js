// What the details of a stop and of a line list, as a tree of elements (#254).
// The page makes the tree into its own elements (app.js); the server writes
// it into the page it sends for the address of the stop or the line, as it is
// at that moment (server/lib/page.js). One drawing for both: what a search
// engine reads in the page as it is sent is what a rider sees once the
// script runs, and a change to the one is a change to the other.
//
// The server's page has no script of its own, so nothing here listens: a row
// says in its data what it opens (data-trip), the chip of the lines of a stop
// is known by its class, and the page listens to the details for them.
// Without the page around it, so that it runs on the server and in the tests
// as it is (test/panel.test.js).

import { journeysPath } from './address.js';
import { metres as metresBetween } from './favourites.js';
import { commaOf, isolatedEach, textDirection, timeRange, towards, withPlainMarks } from './i18n.js';
import { HEART_MIDDLE, heartMark, stopMark, townToShow, townsAlong } from './stops.js';
import { mdiAlert, mdiBookmark, mdiChevronDown, mdiChevronRight, mdiChevronUp, mdiClockOutline, mdiClose, mdiCloseThick, mdiFilterVariant, mdiHeart, mdiInformationOutline, mdiLocationEnter, mdiLocationExit, mdiMapMarker, mdiSwapVertical, mdiTune, mdiWalk } from './vendor/material-design-icons/icons.js';

// The kinds of transport, as the API names them; any other is drawn as "other".
const KINDS = ['subway', 'tram', 'bus', 'suburban', 'regional', 'longdistance', 'coach', 'ferry', 'cable', 'other'];
const kindOf = (mode) => (KINDS.includes(mode) ? mode : 'other');

// From how many seconds late (or early, below zero) a delay has which colour.
export const DELAY_EARLY_S = -60; // ahead of the timetable
export const DELAY_MINOR_S = 120;
export const DELAY_MAJOR_S = 300;
export const DELAY_SEVERE_S = 600;

// Up to this many minutes ahead a departure says in how many it leaves; beyond, its time of day says more (#165).
export const MINUTES_MAX = 60;

// A note is long beyond this many characters (isLong in app.js), and a warning in a list says this much of it (saidOf).
export const NOTE_CHARS = 120;

/**
 * An element: its tag, its attributes, and what is in it. Of what is in it,
 * a text is a text, and an empty one, null, undefined and false are nothing
 * (an empty text in the page would still be a node, and move the line it is
 * on); in the page, an element of its own may stand there as well. An
 * attribute that is null, undefined or false is left out.
 */
export const h = (tag, attrs = {}, ...children) => ({ tag, attrs, children: children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false && child !== '') });

/** The shape of an icon (vendor/material-design-icons) in a box of 24 by 24, as iconSvg in server/lib/page.js and icon in app.js draw it. */
export const iconOf = (shape, attrs = {}) => h('svg', { class: 'icon', viewBox: '0 0 24 24', 'aria-hidden': 'true', ...attrs }, h('path', { d: shape }));

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** The tree as HTML, for the page the server sends. */
export function toHtml(node) {
  if (typeof node === 'string' || typeof node === 'number') return escapeHtml(node);
  const attrs = Object.entries(node.attrs)
    .filter(([, value]) => value !== null && value !== undefined && value !== false)
    .map(([key, value]) => (value === true ? ` ${key}` : ` ${key}="${escapeHtml(value)}"`))
    .join('');
  return `<${node.tag}${attrs}>${node.children.map(toHtml).join('')}</${node.tag}>`;
}

// ---------- delays ----------

/** The colour class of a delay, in seconds: early, ok, minor, major, severe, or none where none is known. */
export function delayClass(delay) {
  if (delay === null || delay === undefined) return 'none';
  // (as delayText shows it)
  const shown = Math.round(delay / 60) * 60;
  if (shown <= DELAY_EARLY_S) return 'early';
  if (shown < DELAY_MINOR_S) return 'ok';
  if (shown < DELAY_MAJOR_S) return 'minor';
  if (shown < DELAY_SEVERE_S) return 'major';
  return 'severe';
}

/** A delay in seconds as whole minutes: "+3", "±0", "−1"; nothing where none is known. */
export function delayText(delay) {
  if (delay === null || delay === undefined) return '';
  const minutes = Math.round(delay / 60);
  if (minutes === 0) return '±0';
  return minutes > 0 ? `+${minutes}` : `−${-minutes}`;
}

/** The name of a line on the colour of its kind (style.css gives the colour by data-mode). */
export const badge = (line, mode, ...more) => h('span', { class: 'badge', 'data-mode': kindOf(mode) }, line, ...more);

/**
 * A line as a rider says it: a name that is a number with the kind of the
 * line before it, "Tram 10", "Bus 36"; "U1" or "RE 31" as they are, as the
 * server names it (labelled in server/lib/addresses.js). Where its stop has
 * the name in two kinds (`both`), with the kind whatever the name is: a bus
 * named U1 that stands in for the U-Bahn is "Bus U1".
 */
export const lineSaid = (name, mode, { t }, both = false) => (both || /^\d/.test(name) ? `${t(`address.kind.${kindOf(mode)}`)} ${name}` : name);

/** What the badge of a line says: its name, and where its stop has that in two kinds (`both`), or the list, with the short name of its kind before it (lineBadge). */
export function badgeText(name, mode, { t }, both = false) {
  const short = both ? t(`badge.kind.${kindOf(mode)}`) : '';
  return short && !name.startsWith(short) ? `${short} ${name}` : name;
}

/**
 * The badge of a line in a list of departures: where its stop has the name
 * in two kinds (`both`), such as tram 4 and a bus 4 that stands in for it,
 * with the short name of its kind before the name, "Tram 4" and "Bus 4", as
 * colour alone would not tell them apart; not where the name begins with it
 * already ("U1"). A screen reader hears the line as a rider says it (lineSaid).
 */
export function lineBadge(name, mode, context, both = false) {
  const shown = badgeText(name, mode, context, both);
  const said = lineSaid(name, mode, context, both);
  return said === shown ? badge(shown, mode) : badge([], mode, h('span', { 'aria-hidden': 'true' }, shown), h('span', { class: 'spoken' }, said));
}

/**
 * The names whose badges say their kind (lineBadge) in departures from one
 * stop or several: those each stop has that day in more than one kind (its
 * `today.twoKinds` from api/departures), and those the departures show in
 * more than one, as where one stop of several has the tram and another the
 * bus, or after midnight.
 * @param todays the `today` of each stop, or null
 */
export function twoKinds(todays, departures) {
  const names = new Set(todays.flatMap((today) => today?.twoKinds ?? []));
  const kinds = new Map();
  for (const { line, mode } of departures) {
    if (!kinds.has(line)) kinds.set(line, new Set());
    kinds.get(line).add(kindOf(mode));
  }
  for (const [name, modes] of kinds) if (modes.size > 1) names.add(name);
  return names;
}

export const delayNode = (delay) => h('span', { class: 'delay', 'data-delay': delayClass(delay) }, delayText(delay));

/**
 * A clock time without what a language writes before or after its digits:
 * "1:34 PM" is "1:34", "13:34" stays. Beside the time a train leaves, the
 * planned time needs no "PM": a delay is minutes, and the time before it
 * says which half of the day it is.
 */
export const clockOf = (text) => text.replace(/^\D+|\D+$/g, '');

/**
 * The delay where a list shows the time a train leaves or arrives: as a sum
 * with the planned time, "13:36+1" after "13:37" ("1:36+1" after "1:37 PM"),
 * the planned time grey and as wide as any clock time, so that the signs line
 * up down the list (style.css). On time the planned time is left out and
 * "±0" stands in its place; without a delay known, nothing. A screen reader
 * hears the planned time in full, "planned 1:36 PM", before the delay.
 * @param context { t, time }: the texts and the time of day of a moment
 */
export function delaySum(planned, delay, { t, time }) {
  const text = delayText(delay);
  if (!text) return delayNode(delay);
  const shown = leavesAt({ planned, delay }) !== planned;
  return h('span', { class: 'delay', 'data-delay': delayClass(delay) },
    h('span', { class: 'planned' }, shown ? [h('span', { 'aria-hidden': 'true' }, clockOf(time(planned))), h('span', { class: 'spoken' }, `${t('departures.planned', { time: time(planned) })} `)] : null),
    text);
}

/**
 * Where no delay of a departure is reported while delays come in for others:
 * the map's question mark (delayFlag) in the place of the delay, so that it
 * is not taken for one on time; a screen reader hears what it means.
 * @param withPlanned whether the place of the planned time comes before it, as in a sum (delaySum): it then lines up with the other delays
 */
export const unknownDelay = ({ t }, withPlanned = true) => h('span', { class: 'delay', 'data-delay': 'none' },
  withPlanned ? h('span', { class: 'planned' }) : null, h('span', { 'aria-hidden': 'true' }, '?'), h('span', { class: 'spoken' }, t('departures.noDelay')));

/** Whether a note of the feed warns: of what is wrong with a trip or a stop right now, such as the reason for a delay. */
export const warns = (note) => note.severity === 'warning' || note.severity === 'severe';

/** What the warnings of a train say, for its sign in a list: a line each, and of a long one how it begins. */
export function saidOf(warnings) {
  return warnings
    .map((note) => {
      const line = note.text.replace(/\s+/g, ' ');
      return line.length > NOTE_CHARS ? `${line.slice(0, NOTE_CHARS).trimEnd()} …` : line;
    })
    .join('\n');
}

/**
 * The sign of a warning. In the notes it stands where a note that does not
 * warn has its bullet, before what the warning says. In a list of trains it
 * stands for the warning: `said` is then what the warning says, which a
 * screen reader reads out and a pointer on the sign is shown (showSaid in app.js).
 */
export function warningSign(said, { t }) {
  return iconOf(mdiAlert, { class: 'icon sign', 'aria-hidden': null, role: 'img', 'aria-label': said ? t('notes.warningOf', { text: said }) : t('notes.warning'), 'data-said': said || null });
}

/**
 * The delay of a train in a list and, if something is wrong with the train
 * right now, the sign of a warning: after the delay, which the warning mostly
 * explains, and before the train. In a list with such a train every row
 * keeps the place of the sign, so that what follows begins at the same place
 * in all of them.
 * @param delay the delay as an element (delayNode), or an empty one of its kind
 * @param signed whether a train of the list has something wrong with it
 */
export function delayCell(delay, warnings, signed, context) {
  if (!signed) return delay;
  return h('span', { class: 'late' }, delay, warnings.length ? warningSign(saidOf(warnings), context) : null);
}

// ---------- departures ----------

/** When a departure leaves, in epoch seconds: as planned, moved by the delay as it is shown. */
export const leavesAt = (dep) => dep.planned + Math.round((dep.delay ?? 0) / 60) * 60;

// Realtime data older than this counts as timetable only. When its fetches
// fail, the server keeps the last delays up to the same age (STALE_AFTER_S in
// server/lib/realtime.js).
export const LIVE_MAX_AGE_S = 180;

/**
 * Whether the server gave an answer with current realtime data, by the times
 * the answer has of both: only then has a departure in it that has no delay
 * none reported (#462). The first answers after the server has paused come
 * without (`realtimeAt` null). One the page held from before answers said so
 * counts as given with them.
 */
export const givenLive = ({ now, realtimeAt }) => realtimeAt === undefined || (realtimeAt !== null && now - realtimeAt < LIVE_MAX_AGE_S);

// How long a departure stays in a list once it has left: as long as the server
// keeps it there (departures() in server/lib/timetable.js). Between two of its
// answers, and where they stop coming, the page leaves it out by itself then.
export const GONE_S = 30;

/** Whether a departure has left long enough to be out of the lists, by the clock it is drawn at (context.now). */
export const leftAlready = (dep, now) => now !== undefined && leavesAt(dep) < now - GONE_S;

// ---------- departures from a trip's arrival (#428) ----------

// The minutes to change at a stop that a rider sets: whole minutes, never 0,
// as no one makes a change of 0 minutes.
export const CHANGE_MIN = 1;
export const CHANGE_MAX = 60;
// (unless set, #430: getting out, to another platform or over a street with
// its lights takes some minutes, which no walk between two stops counts)
export const CHANGE_DEFAULT = 3;
// How many of the departures that a trip now misses its list keeps: the
// earliest, the first one it offered, and the closest ones.
const MISSED_KEPT = 3;

// The walking paces a rider can set (#430), in km/h, and the one unless set:
// what the minutes of a walk to another stop are counted at.
export const PACES = [3, 4, 5, 6, 7];
export const PACE = 5;

/** The walking pace as kept in the browser or asked for (?pace=): one of PACES, the usual one where it is another or none. */
export function paceOf(value) {
  const pace = value === null || value === '' ? NaN : Number(value);
  return PACES.includes(pace) ? pace : PACE;
}

// (the keys of its setting, as those of a spin button of five steps: a page is a step as well, or it would scroll the settings)
const PACE_KEYS = { ArrowUp: 1, ArrowDown: -1, PageUp: 1, PageDown: -1, Home: -PACES.length, End: PACES.length };

/** The walking pace after a key in its setting; null for a key that is not its own. */
export function stepPace(pace, key) {
  if (!Object.hasOwn(PACE_KEYS, key)) return null;
  return PACES[Math.min(PACES.length - 1, Math.max(0, PACES.indexOf(pace) + PACE_KEYS[key]))];
}

// The longest walks a rider can set (#449), in minutes, and the one unless
// set: none of a connection is longer, nor one to a stop close by.
export const WALKS = [5, 10, 15, 20, 30];
export const WALK = 10;

/** The longest walk as kept in the browser or asked for (?walk=): one of WALKS, the usual one where it is another or none. */
export function walkOf(value) {
  const walk = value === null || value === '' ? NaN : Number(value);
  return WALKS.includes(walk) ? walk : WALK;
}

/**
 * How far one gets on foot in so many minutes at the pace, in metres of the
 * way: the longest whose minutes (walkSeconds) are no more than those.
 */
export const reachOf = (minutes, pace) => Math.floor((minutes * 50 * paceOf(pace)) / 3);

/** How many minutes a pace takes for 1 km, as a figure to compare it by: the way itself, nothing on top. */
export const kmMinutes = (pace) => Math.round(60 / pace);

/**
 * How long the way of a walk is where only the straight line between its two
 * ends is known, in whole metres: 30 % longer, for the way around buildings
 * and across streets. On the footpaths of OpenStreetMap (#449) it is that on
 * average.
 */
export const estimated = (straight) => Math.round((Math.round(straight) * 13) / 10);

/**
 * How long a walk takes, in seconds, by the metres of its way at the pace in
 * km/h: in whole minutes, rounded up. A pace that is not offered counts as
 * the usual one.
 */
export function walkSeconds(metres, pace) {
  const kmh = PACES.includes(pace) ? pace : PACE;
  // (metres / (km/h ÷ 3.6) seconds is metres × 3 / (50 × km/h) minutes: in
  // whole numbers, so that 26 minutes do not come out as 26.0000001)
  return Math.ceil((Math.round(metres) * 3) / (50 * kmh)) * 60;
}

/**
 * How long a walk is said to be, in metres: the way its minutes are counted
 * from (walkSeconds), to 10 m (#430). At least 10: the platforms of two
 * stations on one spot are still two platforms.
 */
export function countedMetres(metres) {
  return Math.max(10, Math.round(metres / 10) * 10);
}

/** Where the list from a trip's arrival starts: the minute it is shown to arrive in (leavesAt), plus the minutes to change. */
export const startOf = (arrival, change) => Math.floor(leavesAt(arrival) / 60) * 60 + change * 60;

/**
 * The departures of a list from a trip's arrival as its rows: each with the
 * minutes it leaves to change, from the minute the arrival is shown in to
 * that it is shown to leave in (leavesAt), at a stop close by from when the
 * rider has walked there (#430); `short` below the minutes set, `missed` in
 * the minute they are there or before it, by how many minutes. Those that have
 * left go (leftAlready); of more than MISSED_KEPT missed, the earliest and
 * the closest stay. In the order they are given, which is the order they
 * leave.
 * @param arrival { planned, delay } as api/departures has it
 * @returns [{ dep, kind: 'change' | 'short' | 'missed', minutes, by }]
 */
export function changeRows(departures, arrival, change, now) {
  const arrives = Math.floor(leavesAt(arrival) / 60);
  const rows = departures.filter((dep) => !leftAlready(dep, now)).map((dep) => {
    // (what is left at the stop it leaves from: from one close by after the walk there, #430)
    const minutes = Math.floor(leavesAt(dep) / 60) - arrives - (dep.walk?.minutes ?? 0);
    return { dep, kind: minutes <= 0 ? 'missed' : minutes < change ? 'short' : 'change', minutes, by: Math.max(0, -minutes) };
  });
  const missed = rows.filter((row) => row.kind === 'missed');
  if (missed.length <= MISSED_KEPT) return rows;
  // (the closest by how much they are missed by, the later of two alike: after a walk they need not be the last to leave, #430)
  const closest = missed.slice(1).reverse().sort((a, b) => a.by - b.by).slice(0, MISSED_KEPT - 1);
  const kept = new Set([missed[0], ...closest]);
  return rows.filter((row) => row.kind !== 'missed' || kept.has(row));
}

/**
 * The minutes to change as typed into their field: digits of any script (a
 * digit counts by its place in its run of ten, so ٣ is 3 as 3 is), a comma
 * or a point before decimals, rounded, from CHANGE_MIN to CHANGE_MAX; null
 * for what is no number.
 */
export function readChange(text) {
  const plain = String(text).trim().replace(/\p{Nd}/gu, (digit) => {
    let zero = digit.codePointAt(0);
    while (/\p{Nd}/u.test(String.fromCodePoint(zero - 1))) zero--;
    return String((digit.codePointAt(0) - zero) % 10);
  }).replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(plain)) return null;
  return Math.min(CHANGE_MAX, Math.max(CHANGE_MIN, Math.round(Number(plain))));
}

// (the keys of the field of the minutes, as those of a spin button: up and down by one, a page by five)
const CHANGE_STEPS = { ArrowUp: 1, ArrowDown: -1, PageUp: 5, PageDown: -5, Home: -CHANGE_MAX, End: CHANGE_MAX };

/** The minutes to change after a key in their field, from CHANGE_MIN to CHANGE_MAX (Home and End go there); null for a key that is not theirs. */
export function stepChange(change, key) {
  if (!Object.hasOwn(CHANGE_STEPS, key)) return null;
  return Math.min(CHANGE_MAX, Math.max(CHANGE_MIN, change + CHANGE_STEPS[key]));
}

const departureKey = (dep) => `${dep.trip} ${dep.planned}`;

/**
 * The departures a stop's list shows, of those of its answer that are still
 * to come (leftAlready). Where the connection is lost, those the page holds
 * for that (`later`, #364) join them and move up as others leave: all of
 * them that the answer has not, by when they leave. (They may be of an answer
 * a few minutes older: one whose delay has grown since may lie among the
 * answer's own now; the answer's have its newer delays.) At most `limit` of
 * them; `more` where the page holds more after them, and `reserve` those
 * of them that came from `later`.
 */
export function heldDepartures(board, now, lost, limit = Infinity) {
  const listed = board.departures ?? [];
  let all = listed;
  let reserve = new Set();
  if (lost && board.later?.length) {
    const seen = new Set(listed.map(departureKey));
    reserve = new Set(board.later.filter((dep) => !seen.has(departureKey(dep))));
    all = [...listed, ...reserve].sort((a, b) => leavesAt(a) - leavesAt(b));
  }
  const ahead = all.filter((dep) => !leftAlready(dep, now));
  return { departures: ahead.slice(0, limit), more: ahead.length > limit, reserve };
}

/**
 * The next departure of a way of a stop's lines: its own, and where the
 * connection is lost and that has left, the next of those held for that
 * after it (`later`, #364), not cancelled; the same trip in those, of an
 * older answer, only once, as the way's own has it.
 */
export function nextOfWay({ departure, later }, now, lost) {
  if (!lost || !departure || !later?.length || !leftAlready(departure, now)) return departure;
  // (by when they leave, as heldDepartures: a trip planned before it may leave after it, late)
  return later.find((dep) => leavesAt(dep) >= leavesAt(departure) && departureKey(dep) !== departureKey(departure) && !dep.cancelled && !leftAlready(dep, now)) ?? departure;
}

/**
 * Every departure that the details of a stop may show now (an answer, or a
 * board's stop's): its own, each way's next, and where the connection is lost
 * those held for that (heldDepartures, nextOfWay). By these the page knows
 * when one has left, which a row that shows the time of day does not count.
 */
export function departuresShown(board, lost) {
  return [
    ...(board.departures ?? []), ...(lost ? board.later ?? [] : []),
    ...(board.lines ?? []).flatMap((line) => line.ways.flatMap((way) => [way.departure, ...(lost ? way.later ?? [] : [])])).filter(Boolean),
  ];
}

/**
 * Where the connection is lost (context.lost), what a list of departures
 * says after the last one the page holds, or alone where all have left: that
 * there are more, once it is back. The page holds only those of its last
 * answers, not the whole timetable (app.js, "a connection lost"): the next
 * two hours of a stop at most (heldDepartures). Quiet: the head says that the
 * connection is lost, with its sign.
 */
export const whenBack = ({ t }) => h('p', { class: 'panel-empty when-back' }, t('departures.whenBack'));

/**
 * How long until a departure leaves: "4 min", "now" under a minute. Further
 * off than an hour the time it leaves says more (#165): that, or nothing
 * where the row has it already.
 * @param far 'time' or 'none': what stands there beyond the hour
 * @param context { t, time, now }: the texts, the time of day of a moment, and now (epoch seconds)
 */
export function untilText(leaves, far, { t, time, now }) {
  const minutes = Math.floor(leaves / 60) - Math.floor(now / 60);
  if (minutes > MINUTES_MAX) return far === 'time' ? time(leaves) : '';
  return minutes < 1 ? t('departures.now') : t('departures.minutes', { count: minutes });
}

/** The minutes until a departure leaves, which the page counts down by themselves between two answers of the server (tickTimes in app.js). */
export function minutesNode(dep, far, context) {
  const leaves = leavesAt(dep);
  return h('span', { class: 'minutes', 'data-leaves': leaves, 'data-far': far }, untilText(leaves, far, context));
}

/**
 * Where in a list of departures the next day begins, which a line says
 * ("tomorrow"): the first planned for a later date, or -1. The list is in the
 * order they leave, and one of the day before that leaves late, after
 * midnight, is among those of today (#193).
 * @param context { day, now }: the date of a moment as YYYY-MM-DD where the area is, and now
 */
export function tomorrowAt(departures, { day, now }) {
  const today = day(now);
  // (dates as YYYY-MM-DD, which compare as the days do)
  return departures.findIndex((dep) => day(dep.planned) > today);
}

/**
 * The departures of a stop, as the details list them: a row for each, which
 * opens its trip; where the next day begins, a line between two lists. Of a
 * stop opened from a trip that has not arrived there yet (#428, the page
 * alone: context.change), the trip's arrival first (arrivalRow) and each
 * departure with the minutes it leaves to change (changeRows).
 * @param board as api/departures answers
 * @param context { t, time, day, now, times, change }: times is the visitor's
 *   way of showing them (time of day, minutes or both); change the minutes to
 *   change at a stop where the list is from board.arrival
 */
export function departureLists(board, context) {
  const { t } = context;
  // (not those that have left: GONE_S; where the connection is lost, as many as the answer listed, those held for that
  // moving up, and the line that more come once it is back only after the last of them; their delays grey as their
  // answer's are, from `staleS` after it, laterNow)
  const { departures, more, reserve } = heldDepartures(board, context.now, context.lost, board.departures.length || Infinity);
  const old = context.staleS !== undefined && context.now - (board.laterNow ?? -Infinity) >= context.staleS;
  const signed = departures.some((dep) => dep.warnings.length > 0);
  // (the badges of a name the stop has in two kinds say their kind)
  const withKinds = { ...context, twoKinds: twoKinds([board.today], departures) };
  // (from an arrival, the minutes each leaves to change, and of those the trip misses the earliest and the closest, #428)
  const arrival = arrivalOf(board, context);
  const sorted = arrival?.state === 'ahead' ? changeRows(departures, arrival, context.change, context.now) : departures.map((dep) => ({ dep }));
  const rows = sorted.map(({ dep, ...change }) => h('li', { class: old && reserve.has(dep) ? 'stale' : null }, departureRow(dep, signed, withKinds, false, false, change.kind ? change : null)));
  // (in a list of its own, as with all lines: its buttons would widen the column of the minutes of every row below)
  const first = arrival ? h('ul', { class: 'rows departures arrival-list' }, h('li', { class: 'arrival' }, arrivalRow(arrival, withKinds))) : null;
  const list = (part) => h('ul', { class: `rows departures${signed ? ' signed' : ''}` }, part);
  // (the 24 hours the text speaks of are the furthest departures() in server/lib/timetable.js looks; where the
  // connection is lost, the page does not know there are none: the note in the head says why it is empty)
  if (!rows.length) {
    const none = context.lost ? whenBack(context) : h('p', { class: 'panel-empty' }, arrival?.state === 'ahead' ? t('arrival.none') : t('departures.none'));
    return first ? [first, none] : [none];
  }
  const split = tomorrowAt(sorted.map(({ dep }) => dep), context);
  const top = split < 0 ? rows : rows.slice(0, split);
  const lists = [first, top.length ? list(top) : null, ...(split < 0 ? [] : [h('h2', { class: 'rows-head day-head' }, t('departures.tomorrow')), list(rows.slice(split))])].filter(Boolean);
  return context.lost && !more ? [...lists, whenBack(context)] : lists;
}

/**
 * The row of a departure, which opens its trip, in two lines and in the
 * order of a board: the line's badge, where it goes, and on the right when it
 * leaves, the minutes until then or, where the visitor chose times of day,
 * the time; below where it goes, in small print, the time it leaves where the
 * minutes stand on the right, the delay as a sum with the planned time
 * (delaySum; beside minutes alone), and the platform. Without a delay
 * reported while delays come in for others (`live`), the map's question
 * mark (unknownDelay). The badge says the kind where the stop has the line's
 * name in two kinds (context.twoKinds, lineBadge).
 * @param signed whether a train of its list has something wrong with it (delayCell)
 * @param byLine whether it is the next departure of a way in the list of a
 *   stop's lines (lineLists): without the badge, which its line has, and
 *   one of another day says so where the minutes stand
 * @param resting whether it is no button: what the row a trip was opened by
 *   said of it, under the head of the trip where it did not load (app.js),
 *   without the badge the head has
 */
export function departureRow(dep, signed, context, byLine = false, resting = false, change = null) {
  const { t, time, day, now, live } = context;
  // (from an arrival, the time it leaves always below its destination: what stands on the right is not until then, #428)
  const times = change ? 'both' : context.times;
  const later = byLine && day(dep.planned) > day(now);
  const unknown = live && !dep.cancelled && (dep.delay === null || dep.delay === undefined);
  const leaves = () => h('span', { class: 'time' }, time(leavesAt(dep)));
  // (on the right: one of another day says so, also from an arrival beyond the hour; with both, beyond the hour nothing, as
  // the time is below)
  const when = change && !(later && change.minutes > MINUTES_MAX) ? changeNode(change, context, dep.walk?.minutes > 0)
    : later ? h('span', { class: 'day' }, t('departures.tomorrow'))
      : times === 'time' ? leaves()
        : minutesNode(dep, times === 'minutes' ? 'time' : 'none', context);
  const classes = `row departure times-${times}${byLine || resting ? ' by-line' : ''}${dep.cancelled ? ' cancelled' : ''}${change?.kind === 'missed' ? ' missed' : ''}${dep.stop ? ' merged' : ''}`;
  return h(resting ? 'div' : 'button', resting ? { class: `${classes} resting` } : { type: 'button', class: classes, 'data-trip': dep.trip },
    byLine || resting ? null : lineBadge(dep.line, dep.mode, context, context.twoKinds?.has(dep.line)),
    h('span', { class: 'name', title: dep.to }, dep.to),
    // (of a stop close by, which a list from an arrival has, #428: from where, as on a board of several stops)
    // (and how long the walk there is, #430: none to speak of between two stations on one spot)
    dep.stop ? h('span', { class: 'stop' }, ...(dep.walk?.minutes > 0
      ? [h('span', { 'aria-hidden': 'true' }, t('board.from', { stop: dep.stop }), '\u00a0· ', h('span', { class: 'walk' }, t('walk.minutes', { count: dep.walk.minutes }))),
        h('span', { class: 'spoken' }, t('board.from', { stop: dep.stop }), commaOf(context.lang), t('walk.said', { count: dep.walk.minutes }))]
      : [t('board.from', { stop: dep.stop })])) : null,
    h('span', { class: 'details' },
      times === 'both' || later ? leaves() : null,
      delayCell(dep.cancelled ? h('span', { class: 'delay' }) : unknown ? unknownDelay(context, times !== 'minutes') : times === 'minutes' ? delayNode(dep.delay) : delaySum(dep.planned, dep.delay, context), dep.warnings, signed, context),
      h('span', { class: 'platform' }, dep.cancelled ? t('departures.cancelled') : dep.platform ? t('stop.platform', { platform: dep.platform }) : '')),
    when,
  );
}

/**
 * The stop a departure leaves from, for the trip opened from it to be shown
 * with that stop chosen: one close by, where it leaves from there (#435), else
 * the one whose details are open.
 * @param open that one, as stopOpen in app.js has it
 */
export function leftFrom(dep, open) {
  return dep?.station ? { id: dep.station, name: dep.stop, lat: dep.at[0], lon: dep.at[1] } : open;
}

/**
 * The same for a line opened from the list of all lines: the stop close by
 * its next departure leaves from, where it leaves the open one no way.
 * @param line { name, mode, agency, at } @param lines those of the answer
 */
export function lineLeftFrom({ name, mode, agency, at }, lines, open) {
  const line = lines?.find((one) => one.name === name && one.mode === mode && one.agency === agency && String(one.at) === String(at));
  const next = (line?.ways ?? []).map((way) => way.departure).filter(Boolean).sort((a, b) => leavesAt(a) - leavesAt(b));
  return next.every((dep) => dep.station) ? leftFrom(next[0], open) : open;
}

/**
 * The arrival a list of a stop's departures is from (#428): that of the
 * answer, where the page asks for the list from an arrival (context.change);
 * null where there is none, or the trip has arrived and the list is from now.
 */
const arrivalOf = (board, context) => (context.change && board.arrival && board.arrival.state !== 'arrived' ? board.arrival : null);

/**
 * On the right of a departure from an arrival (#428): the minutes it leaves
 * to change, over what they are; "only" below the minutes set; one the trip
 * misses by how much, or that it leaves as the trip arrives. Said in words.
 * Above an hour nothing, as of the minutes until a departure (MINUTES_MAX):
 * the time it leaves stands below.
 * One that leaves a stop close by as the rider gets there on foot is missed,
 * and no more: it does not leave as the trip arrives (#430).
 * @param change { kind, minutes, by } of changeRows
 * @param walked whether it leaves a stop the rider walks to
 */
function changeNode({ kind, minutes, by }, { t }, walked) {
  if (minutes > MINUTES_MAX) return h('span', { class: 'minutes change' });
  const [shown, below, said] = kind === 'missed' && by === 0 && walked ? [t('arrival.missed'), null, t('arrival.missed')] : kind === 'missed'
    ? [t('arrival.missed'), by === 0 ? t('arrival.onArrival') : t('arrival.by', { count: by }), by === 0 ? t('arrival.missedOnArrival') : t('arrival.missedSaid', { count: by })]
    : kind === 'short' ? [t('arrival.short', { count: minutes }), t('arrival.change'), t('arrival.shortSaid', { count: minutes })]
      : [t('departures.minutes', { count: minutes }), t('arrival.change'), t('arrival.said', { count: minutes })];
  return h('span', { class: 'minutes change' }, h('span', { 'aria-hidden': 'true' }, shown), below === null ? null : h('small', { 'aria-hidden': 'true' }, below), h('span', { class: 'spoken' }, said));
}

/**
 * The first row of a list from a trip's arrival at the stop (#428), which is
 * no button: the trip's badge, "Arrival", below it when it comes with the
 * delay as a sum and its platform, said as one sentence; on the right the
 * minutes to change, which open the sheet they are set in, and a cross for the
 * list from now (app.js). Where the stop is skipped or the trip cancelled,
 * it says so in their place, and the list is from now.
 * @param arrival { line, mode, planned, delay, platform, state } as api/departures has it
 */
function arrivalRow(arrival, context) {
  const { t, time, change } = context;
  const ahead = arrival.state === 'ahead';
  const gone = arrival.state === 'skipped' ? t('stop.skipped') : arrival.state === 'cancelled' ? t('trip.cancelled') : null;
  const at = time(leavesAt(arrival));
  // (what the sentence says, hidden from a screen reader where there is one)
  const shown = ahead ? { 'aria-hidden': 'true' } : {};
  const sign = lineBadge(arrival.line, arrival.mode, context, context.twoKinds?.has(arrival.line));
  sign.attrs = { ...sign.attrs, ...shown };
  const unknown = context.live && (arrival.delay === null || arrival.delay === undefined);
  return h('div', { class: `row departure times-both arrival resting${gone ? ' cancelled' : ''}` },
    sign,
    h('span', { class: 'name', ...shown }, t('arrival.title')),
    h('span', { class: 'details', ...shown },
      h('span', { class: 'time' }, at),
      gone ? h('span', { class: 'delay' }) : unknown ? unknownDelay(context) : delaySum(arrival.planned, arrival.delay ?? null, context),
      h('span', { class: 'platform' }, gone ?? (arrival.platform ? t('stop.platform', { platform: arrival.platform }) : ''))),
    ahead ? h('span', { class: 'spoken' }, t('arrival.rowSaid', { line: lineSaid(arrival.line, arrival.mode, context), time: at })) : null,
    ahead ? h('span', { class: 'end' },
      // (named by what it shows, which speech input says, and described by the sentence, which a screen reader adds: WCAG
      // 2.5.3; the space keeps the two words apart in the name)
      h('span', { id: 'least-said', hidden: true }, t('arrival.leastSaid', { count: change })),
      h('button', { type: 'button', class: 'least', 'aria-haspopup': 'dialog', 'aria-describedby': 'least-said', 'data-focus': 'least' },
        h('span', {}, t('arrival.least', { count: change })), ' ', h('small', {}, t('arrival.change'))),
      h('button', { type: 'button', class: 'clear', 'aria-label': t('arrival.fromNow'), title: t('arrival.fromNow'), 'data-focus': 'clear' }, iconOf(mdiClose))) : null);
}

// ---------- the connections from a stop to another (#430) ----------

/** When a ride is shown to leave where one gets on, and to get to where one gets off (leavesAt). */
export const rideLeaves = ({ from }) => leavesAt({ planned: from.dep, delay: from.depDelay });
const rideArrives = ({ until }) => leavesAt({ planned: until.arr, delay: until.arrDelay });
const minutesOf = (seconds) => Math.floor(seconds / 60);

/** When a connection is shown to leave, with a walk at its start when that begins, and to arrive, at the end of one there. */
export function connectionLeaves({ legs }) {
  const first = legs.findIndex((leg) => leg.kind === 'ride');
  return rideLeaves(legs[first]) - legs.slice(0, first).reduce((sum, { minutes }) => sum + minutes * 60, 0);
}
const byLeaving = (a, b) => connectionLeaves(a) - connectionLeaves(b);
export function connectionArrives({ legs }) {
  const last = legs.findLastIndex((leg) => leg.kind === 'ride');
  return rideArrives(legs[last]) + legs.slice(last + 1).reduce((sum, { minutes }) => sum + minutes * 60, 0);
}

/**
 * Whether a connection is over: that it has arrived, and that no ride of it
 * is still to come in, as the first may be where it got so late that the last
 * one was missed long ago (as hasRun in server/lib/connection.js).
 */
export const connectionOver = (connection, now) => connectionArrives(connection) < now && connection.legs.every((leg) => leg.kind !== 'ride' || rideArrives(leg) < now);

/**
 * The rides of a connection, by their place in its legs, that a rider only
 * catches because they leave late: planned as they were, there would be less
 * than CHANGE_MIN left to change to them after the ride and the walk before.
 * Not by the minutes a rider wants to change: with fewer of them left the
 * ride is caught all the same, and the sign would say it is not. Not the first
 * ride where the connection begins with it, nor one in the vehicle the rider
 * is in already (rideOn), nor one that is not late: there may be few minutes
 * to change to it, or none, but not because of its delay. To the first ride a
 * rider may set out on foot at once, not only when the list says to go for it
 * as late as it is.
 * @param now the time it is, in epoch seconds
 */
export function caughtOnlyLate(connection, now) {
  const late = new Set();
  let there = connection.legs[0].kind === 'walk' ? minutesOf(now) * 60 : connectionLeaves(connection);
  let ridden = false;
  connection.legs.forEach((leg, k) => {
    if (leg.kind === 'walk') {
      there += leg.minutes * 60;
      return;
    }
    if (k > 0 && !leg.rideOn && minutesOf(rideLeaves(leg)) > minutesOf(leg.from.dep) && minutesOf(there) + (ridden ? CHANGE_MIN : 0) > minutesOf(leg.from.dep)) late.add(k);
    there = rideArrives(leg);
    ridden = true;
  });
  return late;
}

/** What tells a connection from the others of a list, also once its delays have changed: its trips, and where one gets on each. */
export const connectionKey = ({ legs }) => legs.filter((leg) => leg.kind === 'ride').map((leg) => `${leg.trip} ${leg.from.station}`).join(' ');

/** The rides of a connection as api/connection is asked for them: each by its trip and the calls where one gets on and off. */
export const ridesAsked = ({ legs }) => legs.filter((leg) => leg.kind === 'ride').map((leg) => `${leg.trip}.${leg.from.call}.${leg.until.call}`).join(',');

/** The trips of these rides (ridesAsked), as api/vehicles has their vehicles; an id of a feed may have any letter in it. */
export const tripsAsked = (rides) => [...rides.matchAll(/(.+?_\d{8})\.\d+\.\d+(?:,|$)/g)].map(([, trip]) => trip);

/** Those of `list` that are not among `others`. */
function without(list, others) {
  const has = new Set(others.map(connectionKey));
  return list.filter((one) => !has.has(connectionKey(one)));
}

/**
 * A list with the connections after its last ones, as asked for from its
 * `later` on; and with what an answer has beside them (`also`, for fromPlace).
 */
export function appendConnections(data, answer) {
  const more = saidLive(answer);
  const connections = [...data.connections, ...without(more.connections, data.connections)];
  const also = data.also ?? [];
  return { ...data, connections, also: without([...also, ...without(more.also ?? [], also)], connections), later: more.later };
}

/**
 * A list with the connections before its first ones, as asked for by its
 * `earlier` (#470): `widened` from then on, and for a time one leaves at no
 * longer only of those from that time on (`since`, connectionsShown).
 */
export function prependConnections(data, answer) {
  const more = saidLive(answer);
  const connections = [...without(more.connections, data.connections), ...data.connections];
  const also = data.also ?? [];
  return { ...data, connections, also: without([...without(more.also ?? [], also), ...also], connections), earlier: more.earlier, widened: true, since: null };
}

/**
 * A list asked for again: the new answer, which holds the next ones from now
 * on, and after them those the list showed that leave later than it looks
 * (`later`), as many as were asked for before; and so those before its
 * `earlier`, once the rider has asked for any (prependConnections).
 * @param shown the list as it was, or null
 */
export function mergeConnections(shown, fresh) {
  if (!shown) return fresh;
  const part = (which) => ({ connections: without(shown.connections.filter(which), fresh.connections), also: (shown.also ?? []).filter(which) });
  const none = { connections: [] };
  const after = fresh.later === null ? none : part(({ departure }) => departure >= fresh.later);
  const before = shown.widened && fresh.earlier ? part(({ departure }) => departure < fresh.earlier) : none;
  const list = after.connections.length ? appendConnections(fresh, { ...shown, ...after }) : fresh;
  // (as well where there were none: the button for them has gone, and stays so)
  return before.connections.length || (shown.widened && shown.earlier === null) ? prependConnections(list, { ...shown, ...before }) : list;
}

/**
 * Connections as they go into a list with those of other answers: each marked
 * (`noRealtime`) where theirs was given without realtime data (givenLive), as
 * the list says by its newest answer whether one without a delay has none
 * reported.
 */
function saidLive(answer) {
  if (givenLive(answer)) return answer;
  const mark = (list) => list?.map((one) => ({ ...one, noRealtime: true }));
  return { ...answer, connections: mark(answer.connections), also: mark(answer.also) };
}

/**
 * A list with an answer asked for from `since` on, one of its own connections
 * (#438): it takes the place of what was held from there to where the answer
 * ends (`later`), as a board has more of them than the next ones, and their
 * delays change too.
 */
export function renewConnections(data, answer, since) {
  const more = saidLive(answer);
  const { later } = more;
  const parts = (list = []) => [list.filter((one) => one.departure < since), later === null ? [] : list.filter((one) => one.departure >= later)];
  const [before, after] = parts(data.connections);
  // (one that runs late now is where the answer has it; those before were asked for since, with the next ones)
  const fresh = without(more.connections, before);
  const connections = [...before, ...fresh, ...without(after, fresh)];
  const [alsoBefore, alsoAfter] = parts(data.also);
  const also = without(more.also ?? [], alsoBefore);
  return { ...data, connections, also: without([...alsoBefore, ...also, ...without(alsoAfter, also)], connections), later: after.length ? data.later : later };
}

/**
 * The same for the ones before one of its connections (`before`), as asked for
 * by `before` of a board that ends with the one that matters (#470): the
 * answer takes the place of what was held from its `earlier` up to there.
 */
export function renewEarlier(data, answer, before) {
  const more = saidLive(answer);
  const { earlier } = more;
  const parts = (list = []) => [earlier === null ? [] : list.filter((one) => one.departure < earlier), list.filter((one) => one.departure >= before)];
  const [old, after] = parts(data.connections);
  const fresh = without(more.connections, after);
  const connections = [...without(old, fresh), ...fresh, ...after];
  const [alsoOld, alsoAfter] = parts(data.also);
  const also = without(more.also ?? [], alsoAfter);
  return { ...data, connections, also: without([...without(alsoOld, also), ...also, ...alsoAfter], connections), earlier: old.length ? data.earlier : earlier, widened: true, since: null };
}

// How near to where a ride leaves a rider is there already, in metres: a phone
// knows its place no better than that.
const THERE_M = 30;

/**
 * How long the walk from where the rider is to a stop is, in metres, with its
 * `path` where one is known: as the footpaths have it (walks of
 * FootpathsAround, #449), or reckoned from the straight line, where they say
 * nothing or that it is longer than so much.
 * @param found what walkTo says of the stop
 * @param straight how far it is as the crow flies
 */
const wayOf = (found, straight) => (found?.metres === undefined ? { metres: Math.max(estimated(straight), found?.least ?? 0) } : { metres: found.metres, path: found.path });
/** Such a walk as it is said at a pace: { metres, minutes }, with its path. */
const walkAt = ({ metres, path }, pace) => ({ metres: countedMetres(metres), minutes: walkSeconds(metres, pace) / 60, ...(path ? { path } : {}) });

/**
 * The stops fromPlace asks how far they are on foot, for all of them to be
 * looked for at once: the two that an answer is between, each `whole`, as any
 * platform will do, and where the first ride of each of its connections
 * leaves.
 * @returns [{ lat, lon, whole }]
 */
export function walksAsked({ from, to, connection, connections = [connection], also = [] }) {
  const first = [...connections, ...also].map((one) => firstRide(one).from).filter(({ lat }) => lat !== undefined);
  return [...[from, to].map(({ lat, lon }) => ({ lat, lon, whole: true })), ...first.map(({ lat, lon }) => ({ lat, lon, whole: false }))];
}

/** The longest walk that is offered where nothing is nearer, whatever a rider has set, in minutes (#449). */
const FURTHEST = WALKS.at(-1);

/** Whether one of these connections leaves no earlier than this one, arrives no later and has no more changes: then nobody takes this one. */
const bettered = (one, others) => others.some((other) => minutesOf(connectionLeaves(other)) >= minutesOf(connectionLeaves(one)) && minutesOf(other.arrival) <= minutesOf(one.arrival) && other.changes <= one.changes);

/**
 * An answer from the stop next to the rider, with where they are as its
 * beginning (#430): before the first ride the walk from there to where it
 * leaves (`own`), in place of one from the stop, and the walk alone where
 * that is not too long, without the connections one would walk as far for.
 * The page finds it by itself, for its list and for an open connection, on
 * the footpaths it has loaded (`walkTo`, #449) or from the straight line:
 * where a rider is goes to no server.
 *
 * None of a list begins with a longer walk than they want (#449), but for
 * those from the nearest stop, however far that is: then the list says so
 * (`farther`, the minutes to it), and has no stop that is further still. What
 * it has shown stays, as their position trembles. And where that leaves
 * nothing they can still reach, it has what there is up to FURTHEST away
 * rather than none (`beyond`, with `farther` the minutes to the nearest).
 *
 * The answer is for one who starts at the stop: a connection by another one,
 * too far from the rider, may have taken the place of one from the stop
 * itself, or there may be none though there is one closer to them. What it
 * has beside its connections for them (`also`) is listed with these, but not
 * where one of these leaves no earlier, is there as soon and needs no more
 * changes.
 * @param data as api/journeys or api/connection answers
 * @param place { lat, lon } where the rider is
 * @param pace their walking pace in km/h
 * @param walk their longest walk in minutes
 * @param now the time, for what they can still reach
 * @param mine how far the stop was on foot, in metres, as it was found to be the nearest to them
 * @param walkTo what the footpaths say of the way to a stop, { metres, path }, { least }, null where it has none of FURTHEST, or undefined (walks of FootpathsAround): asked with { lat, lon } and whether any of its platforms will do
 * @param seen the connections the list has shown, by connectionKey
 * @param settled whether no later ones are looked for
 */
export function fromPlace(data, place, { pace, walk: longest, now, mine = 0, walkTo = () => undefined, seen = null, settled = false }) {
  const apart = ({ lat, lon }) => metresBetween(place.lat, place.lon, lat, lon);
  // (without a way of FURTHEST it is further than that. But where that is so of the stop started from as well, the footpaths have a gap around the rider)
  const gap = walkTo(data.from, true) === null;
  const beyondReach = gap ? null : { least: reachOf(FURTHEST, pace) + 1 };
  const onFoot = (stop, whole) => walkAt(wayOf(walkTo(stop, whole) === null ? beyondReach : walkTo(stop, whole), apart(stop)), pace);
  const walked = (connection) => {
    const first = connection.legs.findIndex((leg) => leg.kind === 'ride');
    const { from } = connection.legs[first];
    const straight = apart(from);
    if (Number.isNaN(straight)) return connection;
    const legs = connection.legs.slice(first);
    return { ...connection, legs: straight < THERE_M ? legs : [{ kind: 'walk', own: true, ...onFoot(from, false) }, ...legs] };
  };
  if (data.connection) return { ...data, place, connection: walked(data.connection) };
  const [toStart, allTheWay] = [data.from, data.to].map((stop) => onFoot(stop, true));
  const most = Math.max(longest, toStart.minutes || 0);
  const afoot = ({ legs }) => legs.reduce((sum, leg) => sum + (leg.kind === 'walk' ? leg.metres : 0), 0);
  const own = ({ legs }) => (legs[0].own ? legs[0].minutes : 0);
  const fromStart = (one) => firstRide(one).from.station === data.from.id;
  const wasShown = (one) => Boolean(seen?.has(connectionKey(one)));
  const reachable = (list) => connectionsShown({ connections: list, seen, since: data.since }, now);
  const [listed, also] = [data.connections, data.also ?? []].map((list) => list.map(walked).filter((one) => !(afoot(one) >= allTheWay.metres)));
  const near = (one) => own(one) <= most || fromStart(one);
  const none = !reachable([...listed, ...also].filter(near)).length;
  const wanted = (one) => near(one) || wasShown(one) || (none && settled && own(one) <= FURTHEST);
  const kept = listed.filter(wanted);
  const connections = [...kept, ...also.filter((one) => wanted(one) && (wasShown(one) || !bettered(one, kept)))];
  const shown = reachable(connections);
  const beyond = none && shown.length > 0;
  // (where it was that far as they started from it: they may have gone on since; to the platform a ride leaves from, as its row says)
  const farther = beyond ? Math.min(...shown.map(own)) : walkAt({ metres: mine }, pace).minutes > longest ? Math.min(...(connections.length ? connections.map(own) : [toStart.minutes])) : 0;
  return {
    ...data, place, connections, beyond, farther: farther > longest ? farther : null, home: toStart.minutes || 0,
    walk: allTheWay.minutes <= (settled && !shown.length ? Math.max(most, FURTHEST) : most) ? allTheWay : null,
  };
}

// How far from the true place a rider's own may be to start from: as they walk to a stop, a few streets.
export const VAGUE_M = 500;
// How near to a stop, as the timetable places it, they stand at it: a large station is as wide.
const AT_STOP_M = 150;

/**
 * Where a journey from where the rider is starts for the server (fromPlace):
 * at the served stop that is nearest on foot, from which it knows the walks
 * to those around it as well.
 * @param position { lat, lon, accuracy } of the rider
 * @param goal { lat, lon } of the stop to go to
 * @param near the nearest served stops but that one, each with its `metres` (stopsAround in nearby.js)
 * @param pace their walking pace in km/h
 * @param walkTo what the footpaths say of the way to a stop, as fromPlace takes it
 * @returns { start, mine }, the stop and how far it is on foot in metres, or { why }: that the place is only roughly known
 *   ('vague'), that they are at the stop to go to ('there') or only that one
 *   is no further than FURTHEST ('walk'), both with the `walk` there, or none
 *   is ('far'). The nearest is started from also where it is a longer walk
 *   than they want (#449, fromPlace); one the footpaths have no way of
 *   FURTHEST to only where there is no other
 */
export function startFrom(position, goal, near, pace, walkTo = () => undefined) {
  if (position.accuracy > VAGUE_M) return { why: 'vague' };
  const metres = metresBetween(position.lat, position.lon, goal.lat, goal.lon);
  const walk = walkAt(wayOf(walkTo(goal, true), metres), pace);
  if (metres < AT_STOP_M) return { why: 'there', walk };
  const [first] = near.map((start) => ({ start, cut: walkTo(start, true) === null, ...wayOf(walkTo(start, true), start.metres) })).sort((a, b) => a.cut - b.cut || a.metres - b.metres);
  if (first && walkAt(first, pace).minutes <= FURTHEST) return { start: first.start, mine: Math.max(1, Math.round(first.metres)) };
  return walk.minutes <= FURTHEST ? { why: 'walk', walk } : { why: 'far' };
}

const firstRide = ({ legs }) => legs.find((leg) => leg.kind === 'ride');
export const hasLeft = (at, now) => at < now - GONE_S;
// (a night ends with a pause of more than two hours, AROUND_THE_CLOCK_S in server/lib/facts.js)
const PAUSE_S = 2 * 3600;
// (what goes once a day leaves next at the same time of day: "until 14:15", without its day, would be read as that very one)
export const ONCE_A_DAY_S = 23 * 3600;
// (minutes on foot by which a rider's position trembles while they stay where they are)
const TREMBLE_MIN = 2;

/** Whether the first ride of a connection has left, so that one is on it or has missed it. */
export const underWay = (connection, now) => hasLeft(rideLeaves(firstRide(connection)), now);

/** Whether a rider who sets off now, from where they are, comes too late for a connection's first ride at their pace (fromPlace). */
export const outOfReach = (connection, now) => Boolean(connection.legs[0].own) && minutesOf(connectionLeaves(connection)) < minutesOf(now);

/**
 * The connections of a list that have not left yet: they go as departures do,
 * GONE_S after. From where the rider is (fromPlace), those they can reach,
 * in the order they have to set off for them; one the list showed them while
 * they could (`seen`, by connectionKey) stays until its first ride leaves.
 * Of a list from a chosen time on (`since`, #470) those they can reach who set off
 * no earlier than that; one it showed stays while it is a minute or two before
 * that by now, as their position trembles.
 */
export function connectionsShown({ connections, place, seen, since }, now) {
  const ahead = since > now;
  const stays = (one) => Boolean(seen?.has(connectionKey(one))) && (!ahead || minutesOf(connectionLeaves(one)) >= minutesOf(since) - TREMBLE_MIN);
  const shown = connections.filter((one) => !hasLeft(one.legs[0].own ? rideLeaves(firstRide(one)) : connectionLeaves(one), now)
    && (!outOfReach(one, ahead ? since : now) || stays(one)));
  return place ? shown.sort(byLeaving) : shown;
}

/** Whether anything is known of the delays of these connections: on time is known as well. */
const delaysKnown = (connections) => connections.some(({ legs }) => legs.some((leg) => leg.kind === 'ride' && [leg.from.depDelay, leg.until.arrDelay].some((delay) => delay !== null && delay !== undefined)));

/**
 * Whether nothing is known of the delays of a list for a chosen time (#470),
 * as those it shows leave too far ahead. There is no question mark at each
 * line then: that is for one without a delay among others that have theirs.
 */
const byTimetable = (data, now) => {
  const shown = data.when ? connectionsShown(data, now) : [];
  return shown.length > 0 && !delaysKnown(shown);
};

/** The same of a connection that is open: more than an hour ahead, as within the hour (MINUTES_MAX) its delays are to be expected. */
export const connectionByTimetable = (connection, now) => connectionLeaves(connection) - now > MINUTES_MAX * 60 && !delaysKnown([connection]);

/** Words with some of them in bold, as they are shown, and the same as a text: `say` puts them together, with a mark in place of each of these first. */
function inBold(say, ...words) {
  const marks = words.map((_, k) => String.fromCharCode(0xe000 + k));
  return { shown: say(...marks).split(/([\ue000\ue001])/).map((part) => (marks.includes(part) ? h('b', {}, words[marks.indexOf(part)]) : part)), said: say(...words) };
}

/**
 * What a list is for (leave.js), as the row below its two ends says it (#470):
 * "Leave now", "Leave at 18:00", "Arrive tomorrow by 9:00", its day and its
 * time in bold, "Last connection tonight"; and the same as a text.
 */
function whenSaid(when, { t, time, dayNear, nightNear, now }) {
  if (!when) return { shown: [t('leave.now')], said: t('leave.now') };
  if (when.kind === 'last') return inBold((night) => t('leave.last', { night }), nightNear(when.night, now));
  const arrive = when.kind === 'arrive';
  const day = dayNear(when.at, now);
  if (!day) return inBold((timeAs) => (arrive ? t('leave.arrive', { time: timeAs }) : t('leave.at', { time: timeAs })), time(when.at));
  return inBold((dayAs, timeAs) => (arrive ? t('leave.arriveDay', { day: dayAs, time: timeAs }) : t('leave.dayAt', { day: dayAs, time: timeAs })), day, time(when.at));
}

/** That the time chosen for a list has passed, or the last connection has left, and those listed are from now (#470). */
const overSaid = (over, { t, lang, whenWas, now }) => (over.kind === 'last' ? t('leave.lastGone') : firstUp(t('leave.over', { time: whenWas(over.at, now) }), lang));

/**
 * What a list says of itself that is for when one has to be there, or for the
 * last connections of a night (#470): above them (`note`), that none is in
 * time, that there is no last one or that it has left; else where the ones it is about end,
 * after so many of those shown (`end`), and what comes then (`after`).
 */
function aboutTime({ when, last }, shown, { t, time }) {
  if (when?.kind === 'arrive') {
    const inTime = shown.findLastIndex((one) => minutesOf(connectionArrives(one)) <= minutesOf(when.at)) + 1;
    if (inTime) return { end: inTime, after: t('leave.laterArrive', { time: time(when.at) }) };
    return shown.length ? { note: t('leave.tooLate', { time: time(when.at) }) } : {};
  }
  if (last?.allNight) return shown.length ? { note: t('leave.allNight') } : {};
  if (!last?.until && !last?.after) return {};
  // (one held from an answer before may leave a few minutes sooner or later than the newest says)
  const next = shown.findIndex((one) => (last.until ? one.departure > last.until - PAUSE_S / 2 : connectionArrives(one) > last.after));
  const end = next < 0 ? shown.length : next;
  // (they have all left, or none can be reached any more)
  if (!end) return shown.length ? { note: t('leave.lastGone') } : {};
  if (last.until - connectionLeaves(shown[end - 1]) >= ONCE_A_DAY_S) return {};
  return { end, after: last.until ? t('leave.nothingUntil', { time: time(next < 0 ? last.until : connectionLeaves(shown[next])) }) : t('leave.laterArrive', { time: time(last.after) }) };
}

/**
 * What missing the change to a ride leaves a rider with (#470), as its
 * connection says it where that is nothing more that night (`stranded` of the
 * ride): "nothing more tonight", or before the evening "today"; or when one is
 * there, where something leaves that night still or it is another one than now,
 * and once the connection is open (`exact`), unless that is a day later. Null
 * where there is nothing to say.
 */
function missedSaid({ stranded, ...leg }, { t, time, night, now }, exact = false) {
  if (!stranded) return null;
  const { until, arrival } = stranded;
  const leaves = rideLeaves(leg);
  const said = (what) => inBold((whatAs) => t('missed.if', { what: whatAs }), what);
  // (about a day later its time would be read as that very day's)
  const there = until !== null && arrival - leaves < ONCE_A_DAY_S ? said(t('missed.arrival', { time: time(arrival) })) : null;
  if (until === undefined) return there;
  const tonight = night(leaves);
  // (a night ends at five, and what goes from four on is the morning's: an hour on it is in the next one)
  const inNight = until !== null && night(until + 3600) === tonight;
  const evening = night(leaves + 11 * 3600) !== tonight;
  return (exact || inNight || tonight !== night(now) ? there : null) ?? said(evening ? t('missed.tonight') : t('missed.today'));
}

/** Of the changes of a connection the one that leaves one the longest with nothing, as missedSaid says it; or null. */
function worstMissed({ legs }, context) {
  const there = ({ stranded }) => stranded.arrival ?? Infinity;
  const changes = legs.filter((leg) => missedSaid(leg, context) !== null);
  return changes.length ? missedSaid(changes.reduce((worst, leg) => (there(leg) > there(worst) ? leg : worst)), context) : null;
}

/** An open connection as the server says it again: what was known of missing its changes stays where that had no time to be looked for (no `stranded`, #470). */
export function keepMissed(connection, held) {
  const known = new Map(held?.legs.filter(({ stranded }) => stranded !== undefined).map(({ trip, from, stranded }) => [`${trip} ${from.station}`, stranded]));
  const kept = ({ kind, trip, from, stranded }) => kind === 'ride' && stranded === undefined && known.has(`${trip} ${from.station}`);
  if (!connection.legs.some(kept)) return connection;
  return { ...connection, legs: connection.legs.map((leg) => (kept(leg) ? { ...leg, stranded: known.get(`${leg.trip} ${leg.from.station}`) } : leg)) };
}

/** So many minutes as they are shown, from an hour on in hours: "28 min", "1 h 50 min". */
function inHours(all, { t }) {
  const [hours, minutes] = [Math.floor(all / 60), all % 60];
  return hours === 0 ? t('departures.minutes', { count: minutes }) : minutes === 0 ? t('journeys.hours', { hours }) : t('journeys.hoursMinutes', { hours, minutes });
}

/** How long a connection or a ride takes, by the minutes it is shown to leave and to arrive in: "28 min", "1 h 50 min"; and spoken. */
function lasts(leaves, arrives, { t }) {
  const all = minutesOf(arrives) - minutesOf(leaves);
  const [hours, minutes] = [Math.floor(all / 60), all % 60];
  return { shown: inHours(all, { t }), said: [hours ? t('journeys.hoursSaid', { count: hours }) : null, minutes || !hours ? t('change.said', { count: minutes }) : null].filter(Boolean).join(' ') };
}

/**
 * On the right of a connection, in how many minutes it leaves: "in 4 min",
 * its first word quiet, as the figure is what one looks for; "now"; nothing
 * above an hour, as of a departure (MINUTES_MAX). One that begins with a walk
 * says in how many minutes to set off, "leave in 4 min", so that nobody takes
 * it for when the ride leaves; and one the rider is too late for that it is
 * tight, as at a run they may still catch it. And spoken.
 * @param far whether it says so above an hour as well, in hours: on a board, which is read hours before
 */
export function until(connection, { t, now }, far = false) {
  if (outOfReach(connection, now)) return { shown: [t('journeys.tight')], said: t('journeys.tight'), kind: 'tight' };
  const walks = connection.legs[0].kind === 'walk';
  const kind = walks ? 'go' : null;
  const minutes = minutesOf(connectionLeaves(connection)) - minutesOf(now);
  if (minutes > MINUTES_MAX && !far) return { shown: [], said: '', kind };
  if (minutes < 1) {
    const now = walks ? t('journeys.goNow') : t('departures.now');
    return { shown: [now], said: now, kind };
  }
  const text = walks ? t('journeys.go', { count: minutes }) : t('journeys.in', { count: minutes });
  const figure = t('departures.minutes', { count: minutes });
  const at = text.indexOf(figure);
  const quiet = (part) => (part ? h('span', { class: 'in' }, part) : null);
  const beyond = minutes > MINUTES_MAX;
  // (above an hour the hours in place of the minutes: a text of its own would be one more in each language)
  return { shown: at < 0 ? [text] : [quiet(text.slice(0, at)), beyond ? inHours(minutes, { t }) : figure, quiet(text.slice(at + figure.length))], said: beyond ? '' : walks ? t('journeys.goSaid', { count: minutes }) : t('journeys.inSaid', { count: minutes }), kind };
}

/**
 * What the rows of a connection show and say, in a list and on a board: the
 * steps of its way, the badge of each ride with its delay as the flag a
 * vehicle has on the map, and the sign of a warning where one only catches it
 * because it is late (caughtOnlyLate), and each walk with its minutes; when
 * it leaves and arrives, how long it takes, how often one changes, from where
 * and when its first ride leaves where it begins with a walk, and in how many
 * minutes it leaves. And all that as one sentence.
 * @param unseen whether the walk it begins with is not in its row: a board
 *   says it in its head (journeysBoard). It counts in when to set off and in
 *   what one still catches, not in the times, which are those of what is seen
 * @param far as until takes it
 * @param kept of one a visitor has kept (saved.js): { note, quiet }, how it stands in words, or null, and whether it says nothing
 *   of when it leaves, as it has left or does not run
 */
function journeyParts(connection, context, { unseen = false, far = false, kept = null } = {}) {
  const { t, time, lang } = context;
  const live = context.live && !connection.noRealtime;
  const late = caughtOnlyLate(connection, context.now);
  const steps = connection.legs.map((leg, k) => {
    if (leg.kind === 'walk') return { shown: h('span', { class: 'walk' }, iconOf(mdiWalk), t('departures.minutes', { count: leg.minutes })), said: t('walk.said', { count: leg.minutes }), leg };
    const both = leg.twoKinds || Boolean(context.twoKinds?.has(leg.line));
    const { depDelay } = leg.from;
    const flag = delayFlag(depDelay, live);
    const line = lineSaid(leg.line, leg.mode, context, both);
    const minutes = Math.round((depDelay ?? 0) / 60);
    const said = minutes > 0 ? t('journeys.lateSaid', { line, count: minutes }) : minutes < 0 ? t('journeys.earlySaid', { line, count: -minutes }) : flag ? [line, t('departures.noDelay')].join(commaOf(lang)) : line;
    return {
      shown: [h('span', { class: 'ride' }, lineBadge(leg.line, leg.mode, context, both), flag ? h('span', { class: flag.text.length > 2 ? 'flag wide' : 'flag', 'data-delay': flag.color }, flag.text) : null),
        late.has(k) ? iconOf(mdiAlert, { class: 'icon sign', 'data-said': t('journeys.onlyLate') }) : null],
      said: late.has(k) ? [said, t('journeys.onlyLate')].join(commaOf(lang)) : said,
      leg,
    };
  }).slice(unseen ? 1 : 0);
  const seen = { legs: steps.map(({ leg }) => leg) };
  const [leaves, arrives] = [connectionLeaves(seen), connectionArrives(connection)];
  const [long, when] = [lasts(leaves, arrives, context), kept?.quiet ? { shown: [], said: '', kind: null } : until(connection, context, far)];
  const changes = t('journeys.changes', { count: connection.changes });
  const way = firstUp(steps.map(({ said }) => said).join(`${commaOf(lang)}${t('journeys.then')} `), lang);
  const first = firstRide(connection);
  const board = seen.legs[0].kind === 'walk' ? `${t('board.from', { stop: first.from.name })} ${time(rideLeaves(first))}` : null;
  const missed = kept?.note ? null : worstMissed(connection, context);
  // (a mark at one that is kept, in the list it was found in)
  const marked = !kept && Boolean(context.saved?.(connection.path));
  const saying = (last) => t('journeys.rowSaid', { way, dep: time(leaves), arr: time(arrives), duration: long.said, changes, when: last });
  // (above an hour without when it leaves, which the time says)
  const last = [when.said, board, missed?.said, kept?.note, marked && t('saved.mark')].filter(Boolean).map((part) => firstUp(part, lang)).join(betweenSentences(context));
  const sentence = saying(last);
  return { steps, late, missed, marked, times: timeRange(time(leaves), time(arrives), lang, '', ' – '), arrives: time(arrives), long: long.shown, changes, first, board, when, sentence: last ? sentence : sentence.replace(/([.。।۔])\s*[.。।۔]$/, '$1') };
}

/** What parts two sentences in a language: as it parts those of a row. */
export const betweenSentences = ({ t }) => /[.。।۔]\s*(?=\ue000)/.exec(t('journeys.rowSaid', { way: '', dep: '', arr: '', duration: '', changes: '', when: '\ue000' }))?.[0] ?? '. ';

/** The times of a row (timeRange) with the second one in bold: a rider who has to be there by a time looks for that. */
function arrivalBold(times, arrives) {
  const at = times.lastIndexOf(arrives);
  return [times.slice(0, at), h('b', {}, arrives), times.slice(at + arrives.length)];
}

/** The steps of a way, each with the arrow that leads to it, so that none is left at the end of a line, and what comes after them. */
const wayOfSteps = (steps, name = () => 'step', ...more) => h('span', { class: 'way', 'aria-hidden': 'true' }, steps.map(({ shown }, k) => h('span', { class: name(k) }, k ? iconOf(mdiChevronRight, { class: 'icon then' }) : null, shown)), more);

/**
 * The row of a connection (journeyParts), in two lines: its way; then when it leaves and arrives, both with
 * their delays, how long it takes and how often one changes; where it begins
 * with a walk, in a third line from where and when its first ride leaves; and
 * in a last one that a change is not to be missed (missedSaid). On
 * the right in how many minutes it leaves, or one sets off. Said as one
 * sentence.
 * @param by when one has to be there: the arrival of one that is in time is in bold
 * @param kept of one a visitor has kept (savedLists in saved.js): { path, route, routeSaid, note, wrong, quiet }, its address, by
 *   which it is opened, from where to where it goes, above its row as the list has them for several ways, and spoken; and how it
 *   stands (journeyParts), red where something is `wrong` with it
 */
export function journeyRow(connection, context, { by = null, kept = null } = {}) {
  const { steps, times, arrives, long, changes, board, missed, marked, when, sentence } = journeyParts(connection, context, { kept });
  const inTime = by !== null && minutesOf(connectionArrives(connection)) <= minutesOf(by);
  const which = kept ? { 'data-saved': kept.path, 'data-focus': `saved ${kept.path}` } : { 'data-journey': connectionKey(connection), 'data-focus': `journey ${connectionKey(connection)}` };
  return h('button', { type: 'button', class: 'row journey', ...which },
    kept ? h('span', { class: 'route', 'aria-hidden': 'true' }, kept.route) : null,
    wayOfSteps(steps, undefined, marked ? h('span', { class: 'kept' }, iconOf(mdiBookmark)) : null),
    h('span', { class: 'when', 'aria-hidden': 'true' }, inTime ? arrivalBold(times, arrives) : times, ['', long, changes].join(' · ')),
    board ? h('span', { class: 'board', 'aria-hidden': 'true' }, board) : null,
    missed ? h('span', { class: 'missed', 'aria-hidden': 'true' }, missed.shown) : null,
    kept?.note ? h('span', { class: kept.wrong ? 'stands alert' : 'stands', 'aria-hidden': 'true' }, kept.note) : null,
    h('span', { class: when.kind ? `minutes ${when.kind}` : 'minutes', 'aria-hidden': 'true' }, when.shown),
    h('span', { class: 'spoken' }, kept ? `${kept.routeSaid}${betweenSentences(context)}${sentence}` : sentence));
}

/** What a row says of the walk alone to a destination in walking distance: how long it is, and how far. */
const walkAlone = ({ minutes, metres }, { t, lang }) => [iconOf(mdiWalk),
  h('span', { 'aria-hidden': 'true' }, h('b', {}, t('walk.minutes', { count: minutes })), ' · ', t('walk.metres', { metres })),
  h('span', { class: 'spoken' }, [t('walk.said', { count: minutes }), t('walk.metres', { metres })].join(commaOf(lang)))];

/**
 * The rows of connections in the parts a list has: by day, today's first, or
 * those of the day the list is for, which the row above them names, and those
 * of each day to come with its `name` (dayAhead), as the later ones go on for
 * as long as they are asked for. Where some leave before that day, as the
 * earlier ones may, each day has its name. The night whose last ones are
 * listed is one day until the morning (#470). And after those the list is
 * about a part of its own: `after` in place of a name (aboutTime). The day is
 * that of `leavesOf`, the time a row says.
 */
function inParts(shown, rows, context, { when }, { end, after }, leavesOf = connectionLeaves) {
  const ofNight = when?.kind === 'last';
  const dayOf = (connection) => (ofNight ? context.night : context.day)(leavesOf(connection));
  const usual = ofNight ? when.night : context.day(Math.max(context.now, when?.at ?? 0));
  const early = shown.some((connection) => dayOf(connection) < usual);
  // (the name of the day a night begins on: six hours before any time of it after midnight, also of the night in October that is an hour longer)
  const nightBegan = (at) => (context.night(at) === context.day(at) ? at : at - 6 * 3600);
  const nameOf = (connection) => context.dayAhead(ofNight ? nightBegan(leavesOf(connection)) : leavesOf(connection), context.now);
  const parts = [{ rows: [] }];
  let day = early ? null : usual;
  shown.forEach((connection, k) => {
    if (k === end) parts.push({ after, rows: [] });
    if (day === null || dayOf(connection) > day) {
      day = dayOf(connection);
      parts.push({ name: nameOf(connection), rows: [] });
    }
    parts.at(-1).rows.push(rows[k]);
  });
  if (end === shown.length) parts.push({ after, rows: [] });
  return parts;
}

/** The names that these connections have in two kinds: their badges say their kind, as those of a stop that has a name in two. */
const namesInTwo = (shown) => twoKinds([], shown.flatMap(({ legs }) => legs.filter((leg) => leg.kind === 'ride')));
export const withKinds = (shown, context) => ({ ...context, twoKinds: namesInTwo(shown) });

/** That the server has too many questions for connections just now, and that the page asks again by itself, where it does. */
export const busyText = (again, { t }) => (again ? `${t('journeys.busy')} ${t('journeys.again')}` : t('journeys.busy'));

/**
 * The connections from a stop to another as their details list them: first
 * the walk, where the destination is within walking distance; those that
 * have not left, in the order they leave, those of each day to come under its
 * name (dayAhead); and at the end the way to the later ones. For another time
 * (#470) the way to the earlier ones first, and what is to be said of that
 * time (aboutTime).
 * @param data as api/journeys answers, with later ones after them (appendConnections) and earlier ones before (prependConnections), and
 *   what it was asked for (`when`, leave.js)
 * @param context { change, waiting, busy, loadingLater, laterBusy, loadingEarlier, earlierBusy, lost }
 *   beside what departures take: the rider's minutes to change, and the kinds of
 *   transport they leave out (`without`); whether these, the walking pace or the
 *   longest walk are others now than the list was asked for with, and the server has too many questions to answer the new one, 'again' while
 *   the page asks by itself; whether the later or the earlier ones are on their way, or the
 *   server has too many questions for them; whether the connection is lost, and
 *   whether the list is being asked for just now (`asking`)
 */
export function journeyLists(data, context) {
  const { t } = context;
  // (the way to the earlier ones and that to the later ones, the same above and below the list)
  const wayTo = (which, icon, text, loading) => h('button', { type: 'button', class: which, 'data-focus': which, 'aria-busy': loading ? 'true' : null }, loading ? null : iconOf(icon), h('span', {}, loading ? t('panel.loading') : text));
  // (not what the head does not say: until the new list comes the old one quietly, and without a connection none)
  if (context.waiting && context.lost) return [];
  const crowded = (again) => h('p', { class: 'panel-empty busy' }, busyText(again, context));
  const shown = connectionsShown(data, context.now);
  const planned = byTimetable(data, context.now);
  const drawn = withKinds(shown, planned ? { ...context, live: false } : context);
  const about = aboutTime(data, shown, context);
  const rows = shown.map((connection) => h('li', {}, journeyRow(connection, drawn, { by: data.when?.kind === 'arrive' ? data.when.at : null })));
  const { walk } = data;
  const onFoot = walk ? h('li', {}, h('button', { type: 'button', class: 'row journey walk-only', 'data-focus': 'walk' }, walkAlone(walk, context))) : null;
  const list = (part) => h('ul', context.waiting ? { class: 'rows journeys waiting', 'aria-busy': 'true' } : { class: 'rows journeys' }, part);
  const parts = inParts(shown, rows, context, data, about);
  if (onFoot) parts[0].rows.unshift(onFoot);
  // (why it is so quiet: there are others now, or all have left meanwhile)
  const busy = context.busy && (context.waiting || (!rows.length && data.later !== null)) ? crowded(context.busy === 'again') : null;
  const more = data.when && data.earlier > context.now && !context.lost;
  // (all have left, and what comes after them is on its way: as a board says it)
  const next = !shown.length && context.asking && data.later !== null && !busy && !context.lost && !context.loadingLater;
  const quiet = context.waiting ? ' waiting' : '';
  const lists = [busy,
    more ? h('div', { class: 'list-top' }, wayTo('earlier', mdiChevronUp, t('leave.earlier'), context.loadingEarlier)) : null,
    more && context.earlierBusy && !busy ? crowded(false) : null,
    about.note ? h('p', { class: `list-note${quiet}` }, about.note) : null,
    next ? h('p', { class: 'panel-empty' }, t('panel.loading')) : null,
    ...parts.flatMap((one) => [
      one.after ? h('p', { class: `rows-end${quiet}` }, h('span', {}, one.after)) : null,
      one.name ? h('h2', { class: 'rows-head day-head' }, one.name) : null,
      one.rows.length ? list(one.rows) : null])].filter(Boolean);
  if (context.lost) return [...lists, h('p', { class: 'panel-empty when-back' }, t('journeys.whenBack'))];
  if (!rows.length && data.later === null) {
    const instead = (which, text, name = 'retry') => h('button', { type: 'button', class: name, 'data-focus': which }, text);
    return [...lists, h('p', { class: 'panel-empty none' }, noneText(data, context)), context.without?.length ? instead('all', t('travel.all'), 'retry all') : null, instead('other', t('journeys.other'))].filter(Boolean);
  }
  if (data.later === null) return lists;
  return [...lists, ...(context.laterBusy && !busy ? [crowded(false)] : []), h('div', { class: 'later-row' }, wayTo('later', mdiChevronDown, t('journeys.later'), context.loadingLater))];
}

/** That there are no connections: from now on, or for a chosen time. */
const noneText = ({ to, when }, { t }) => (when ? t('leave.none', { stop: to.name }) : t('journeys.none', { stop: to.name }));

/** The kinds of transport left out of a list, in words: "Without: Long-distance train, Long-distance bus" (#457). */
const withoutText = (without, { t, lang }) => t('travel.without', { modes: without.map((kind) => t(`mode.${kind}`)).join(commaOf(lang)) });

/**
 * What of the settings a list is searched with is not as usual, as it says
 * then why a connection they know is not there (#470): the kinds of transport
 * left out, the minutes to change, the longest walk. Each is a link that opens
 * the sheet with all of them at it (#457), named by what it shows, which speech
 * input says, and described by what it does (WCAG 2.5.3). null where all are as usual.
 */
function searchedWith(context) {
  const { t, lang, change, walk, without = [] } = context;
  const toChange = (what) => t('journeys.change', { what });
  const left = without.length ? withoutText(without, context) : null;
  const facts = [
    left ? { name: 'without', text: left, said: toChange(left) } : null,
    change === CHANGE_DEFAULT ? null : { name: 'least', text: `${t('arrival.least', { count: change })} ${t('arrival.change')}`, said: t('arrival.leastSaid', { count: change }) },
    walk === WALK ? null : { name: 'longest', text: t('journeys.longest', { count: walk }), said: toChange([t('longest.label'), t('change.said', { count: walk })].join(commaOf(lang))) },
  ].filter(Boolean);
  if (!facts.length) return null;
  return h('p', { class: 'facts journey-facts' }, facts.map(({ name, text, said }, k) => [k ? ' · ' : null,
    h('span', { id: `${name}-said`, hidden: true }, said),
    h('button', { type: 'button', class: `link ${name}`, 'aria-haspopup': 'dialog', 'aria-describedby': `${name}-said`, 'data-focus': name }, text)]));
}

// ---------- the list as a board (#438) ----------

/**
 * An answer for one who walks so many minutes to the stop it starts from, as
 * the address of a wall says it (home=, display.js): that walk before each
 * connection, so that it counts in when to set off and in what they can still
 * catch. As it came where there is none. Without the walk to the destination
 * alone, which begins at the stop, not at home. Those that begin at a stop
 * further on are left out where that is a longer walk in all than they want,
 * unless all are, and the others the answer has beside the rest are listed
 * instead, as in a list from where the rider is (fromPlace).
 * @param longest the longest walk they want, in minutes
 */
export function fromHome(data, minutes, longest = Infinity) {
  if (!minutes) return data;
  const near = ({ legs: [begin] }) => begin.kind !== 'walk' || minutes + begin.minutes <= longest;
  const kept = data.connections.filter(near);
  const all = [...kept, ...(data.also ?? []).filter((one) => near(one) && !bettered(one, kept))].sort(byLeaving);
  const connections = all.length ? all : data.connections;
  const walked = (connection) => ({ ...connection, legs: [{ kind: 'walk', own: true, minutes }, ...connection.legs] });
  return { ...data, connections: connections.map(walked), home: minutes, walk: null };
}

/**
 * The head of the connections as a board: where to, and below it from where,
 * with the walk to that stop where the list starts at the rider (fromPlace)
 * or at home (fromHome), and what it is for where a time is chosen, and that
 * none is in time or none the last one, or that the time chosen has passed
 * (#470), and which kinds of transport are left out (#457). To be read, not to be changed: that is done where the list is small.
 * @param data { from, to, home }, and once the list is there its connections
 */
export function journeysBoardHead(data, context, ...more) {
  const { from, to, home } = data;
  const { t, lang, when, over } = context;
  // (that the time has passed, or why the list is not what one asks for: with the note of a list, aboutTime)
  const why = over ? overSaid(over, context) : data.connections && data.when ? aboutTime(data, connectionsShown(data, context.now), context).note : null;
  const said = ({ name, town }) => (townToShow(name, town) ? t('address.stopWithTown', { stop: name, town: townToShow(name, town) }) : name);
  const start = t('board.from', { stop: said(from) });
  const time = when ? whenSaid(when, context).said : null;
  const left = context.without?.length ? withoutText(context.without, context) : null;
  const facts = [
    { shown: start, said: start },
    home > 0 ? { shown: h('span', { class: 'walk' }, t('walk.minutes', { count: home })), said: t('walk.said', { count: home }) } : null,
    time ? { shown: time, said: time } : null,
    left ? { shown: left, said: left } : null,
    why ? { shown: h('span', { class: 'passed' }, why), said: why } : null,
  ].filter(Boolean);
  // (the two in one line where there is room: on a wall, style.css)
  return h('div', { class: 'panel-head board-head journeys' },
    h('div', { class: 'title-line' }, h('h2', {}, t('journeys.to', { stop: said(to) })),
      h('p', { class: 'sub' }, facts.length > 1
        ? [h('span', { 'aria-hidden': 'true' }, facts.flatMap(({ shown }, k) => (k ? [' · ', shown] : [shown]))), h('span', { class: 'spoken' }, facts.map((fact) => fact.said).join(commaOf(lang)))]
        : start)),
    ...more);
}

/**
 * Where the connections from where the rider is (fromPlace) start on a screen
 * on their wall, whose address does not say where that is: at the stop most
 * of those they can still reach begin at, with the minutes they walk there,
 * so that the screen says when to leave as their list does. The stop the list
 * is asked for from is only the nearest: a walk from it to the one they go to
 * would begin with a detour.
 * @returns { path, home } the address of the connections from there, and the minutes
 */
export function homeStart(data, now) {
  const begins = new Map([[data.from.path, []]]);
  for (const connection of connectionsShown(data, now)) {
    const path = outOfReach(connection, now) ? null : connection.start;
    if (!path) continue;
    begins.set(path, [...(begins.get(path) ?? []), connection.legs[0].own ? connection.legs[0].minutes : 0]);
  }
  const [path, walks] = [...begins].reduce((most, one) => (one[1].length > most[1].length ? one : most));
  // (to the platform that is furthest)
  return { path: journeysPath(path, data.to.path), home: walks.length ? Math.max(...walks) : data.home };
}

/** The minutes of the walk that a board says in its head and not in the row: that to the stop the list starts from; null where there is none, as where a row begins with that to another stop (fromPlace). */
function walkInHead({ legs: [begin, next] }, data) {
  return begin.own && (!data.place || next.from.station === data.from.id) ? begin.minutes : null;
}

/**
 * A connection on a board (journeyParts), to be read from afar: its way, when
 * it leaves and arrives, how long it takes and in how many minutes it leaves
 * in large type; below in small print from where and when its first ride
 * leaves where a walk comes first, how often one changes, when it was planned
 * where it is late (its flag is red), and that one only catches it because of
 * that, in words, as a sign alone explains nothing to who cannot touch it.
 * The page leaves out of it what there is no room for, by these classes
 * (fitWays in app.js), and a narrow board has how often one changes and when
 * it was planned beside how long it takes (`beside`; style.css).
 */
function boardConnection(connection, data, context) {
  const { t, time, live } = context;
  const unseen = walkInHead(connection, data) !== null;
  // (for a chosen time, which the head says, no hours that are left until then: only that it leaves soon, as in the list, #470)
  const { steps, late, missed, times, long, changes, first, board, when, sentence } = journeyParts(connection, context, { unseen, far: !data.when });
  const ride = steps.findIndex(({ leg }) => leg === first);
  const planned = delayFlag(first.from.depDelay, live)?.color === 'severe' ? t('departures.planned', { time: time(first.from.dep) }) : null;
  const small = [
    board ? h('span', { class: 'first' }, board, planned ? h('span', { class: 'plan' }, ` (${planned})`) : null) : null,
    h('span', { class: 'changes' }, changes),
    planned && !board ? h('span', { class: 'plan' }, planned) : null,
    late.size ? h('span', { class: 'why' }, t('journeys.onlyLate')) : null,
    missed ? h('span', { class: 'missed' }, missed.shown) : null,
  ].filter(Boolean);
  return h('li', { class: 'conn' },
    wayOfSteps(steps, (k) => (steps[k].leg.kind === 'walk' && k > ride ? 'step between' : 'step')),
    h('span', { class: 'times', 'aria-hidden': 'true' }, times),
    h('span', { class: 'long', 'aria-hidden': 'true' }, long, h('span', { class: 'beside' }, ` · ${changes}`, planned && !board ? h('span', { class: 'plan' }, ` · ${planned}`) : null)),
    h('span', { class: when.kind ? `minutes ${when.kind}` : 'minutes', 'aria-hidden': 'true' }, late.size ? iconOf(mdiAlert, { class: 'icon sign' }) : null, when.shown),
    h('span', { class: 'small', 'aria-hidden': 'true' }, small.flatMap((part, k) => (k ? [h('span', { class: 'dot' }, '\u00a0· '), part] : [part]))),
    h('span', { class: 'spoken' }, sentence));
}

/** The connections a board has of a list (journeysBoard): all of them, or up to the last one that matters; and what is said of that. */
export function boardShown(data, context) {
  const shown = connectionsShown(data, context.now);
  const about = aboutTime(data, shown, context);
  return { shown: about.end ? shown.slice(0, about.end) : shown, about };
}

/**
 * The connections of a list as a board has them below its head: as journeyLists
 * lists them, but in one list, the days to come after a line with their name,
 * and to be read, not tapped; or, where it has none, why, in their place and
 * as large as they would be (`alone`). One for when one has to be there, or
 * for the last ones of a night, ends with the one that matters and what comes
 * after it (`to-end`): where there is no room for all, the first ones go (fitRows in app.js).
 * @param context as journeyLists takes it
 */
export function journeysBoard(data, context) {
  const { t } = context;
  const alone = (text, name = '') => [h('p', { class: `panel-empty${name} alone` }, text)];
  // (asked for with other settings than those it is to be shown for: the old ones quietly while the new ones come, but not
  // where that takes until the connection is back, or the server has time: nobody stands by to see that they are old)
  if (context.waiting && context.lost) return alone(t('panel.loadFailed'));
  if (context.waiting && context.busy) return alone(busyText(context.busy === 'again', context), ' busy');
  const { shown, about } = boardShown(data, context);
  const drawn = withKinds(shown, byTimetable(data, context.now) ? { ...context, live: false } : context);
  const parts = inParts(shown, shown.map((connection) => boardConnection(connection, data, drawn)), context, data, about, (connection) => connectionLeaves(connection) + (walkInHead(connection, data) ?? 0) * 60);
  const { walk } = data;
  if (walk) parts[0].rows.unshift(h('li', { class: 'conn walk-only' }, walkAlone(walk, context)));
  const line = (text, name) => (text ? h('li', { class: name }, h('span', {}, text)) : null);
  const rows = parts.flatMap((one) => [line(one.after, 'day end'), line(one.name, 'day'), ...one.rows]).filter(Boolean);
  const list = rows.length ? [h('ul', { class: `board-rows conns${about.end ? ' to-end' : ''}${context.waiting ? ' waiting' : ''}`, 'aria-busy': context.waiting ? 'true' : null }, rows)] : [];
  // (what is said where nothing is left to show, or after the rows, where they are all there are)
  const said = (text, name) => (rows.length ? [...list, h('p', { class: `panel-empty${name}` }, text)] : alone(text, name));
  if (context.lost) return said(t('journeys.whenBack'), ' when-back');
  if (!shown.length && data.later === null) return said(noneText(data, context), ' none');
  // (all have left, and the later ones are asked for by the page, where the server has time for them)
  if (rows.length) return list;
  return context.busy ? alone(busyText(context.busy === 'again', context), ' busy') : alone(t('panel.loading'));
}

// ---------- one of them, open ----------

/**
 * What an open connection cannot keep, for each ride by its place in its
 * legs: that its trip is cancelled (`cancelled`), that it leaves out the stop
 * where one gets on (`from`) or off (`until`), or that it leaves before one
 * is there, or in that very minute (`missed`; as of a departure, changeRows).
 * @param data as api/connection answers; without its `rides`, as the page has it from the list, only the last
 */
function troubles({ connection: { legs }, rides }) {
  const found = new Map();
  let k = 0;
  let off = false; // (whether the ride before brings nobody to the change)
  legs.forEach((leg, place) => {
    if (leg.kind !== 'ride') return;
    const ride = rides?.[k++];
    const [cancelled, from, until] = [Boolean(ride?.cancelled), Boolean(ride?.stops[0]?.skipped), Boolean(ride?.stops.at(-1)?.skipped)];
    const missed = !off && !cancelled && !from && leg.change !== null && leg.change < CHANGE_MIN;
    // (with a ride that does not come as it should there is no word of the minutes to change, before it and after it)
    found.set(place, { cancelled, from, until, missed, promised: !off && !cancelled && !from });
    off = cancelled || until;
  });
  return found;
}

/**
 * The first of what an open connection cannot keep (troubles): { what }, 'cancelled', 'skipped' with the name of the stop that
 * is left out (`stop`), or 'missed'; null where it keeps all. Until the server has said its rides, what was last known (`trouble`,
 * of one a visitor has kept, saved.js).
 */
export function firstTrouble(data) {
  for (const [k, { cancelled, from, until, missed }] of troubles(data)) {
    if (cancelled) return { what: 'cancelled' };
    if (from || until) return { what: 'skipped', stop: data.connection.legs[k][from ? 'from' : 'until'].name };
    if (missed) return { what: 'missed' };
  }
  return data.rides ? null : data.trouble ?? null;
}

/** The same in words, or null: "Trip cancelled", "Erlangen skipped", "Connection missed". */
export function troubleSaid(trouble, { t }) {
  if (!trouble) return null;
  if (trouble.what === 'cancelled') return t('trip.cancelled');
  return trouble.what === 'skipped' ? `${trouble.stop} ${t('stop.skipped')}` : t('connection.missed');
}

/**
 * The rides of an open connection still to come that one only catches because
 * they are late (caughtOnlyLate): without those one misses all the same, and
 * without the first once one is to have set out for it; from where the visitor
 * is it counts until it leaves, as they are seen not to be there yet.
 */
function needingDelay({ connection }, wrong, { now }) {
  const { legs } = connection;
  const leaves = connectionLeaves(connection);
  const first = legs.findIndex((leg) => leg.kind === 'ride');
  return new Set([...caughtOnlyLate(connection, Math.min(now, leaves))]
    .filter((k) => wrong.get(k).promised && !wrong.get(k).missed && rideLeaves(legs[k]) >= now - GONE_S && !(k === first && !legs[0].own && leaves < now - GONE_S)));
}

const warned = (text, { t }) => [warningSign(null, { t }), h('span', {}, text)];

/**
 * The title of the page with a connection open (#430), as the server writes it
 * as well (connectionWords in server/lib/addresses.js): "Mi., 30. Dez., 13:47 –
 * 14:15 von Nürnberg Plärrer nach Erlangen". With its day as a date, today as
 * well, as it goes with the link, which may be opened another day (#477).
 */
export function connectionTitle({ from, to, connection }, { t, time, dayDate, lang }) {
  const [leaves, arrives] = [connectionLeaves(connection), connectionArrives(connection)];
  const times = `${dayDate(leaves)}${commaOf(lang)}${timeRange(time(leaves), time(arrives), lang, '', ' – ')}`;
  return t('address.connectionTitle', { times, from: withItsTown(from, { t }), to: withItsTown(to, { t }) });
}

/** The lines of a connection for what leaves the page with its link (#477): "Bus 36, S1, RE 10". */
export function connectionLines({ legs }, context) {
  const lines = legs.filter((leg) => leg.kind === 'ride').map((leg) => lineSaid(leg.line, leg.mode, context, leg.twoKinds));
  return firstUp(isolatedEach(lines, context.lang).join(commaOf(context.lang)), context.lang);
}

/** What a preview of the link of a connection says below its title (#477): its lines, how long it takes and how often one changes. */
export function connectionDescription({ connection }, context) {
  const { t, lang } = context;
  const lasting = lasts(connectionLeaves(connection), connectionArrives(connection), context).shown;
  return [connectionLines(connection, context), ...isolatedEach([lasting, t('journeys.changes', { count: connection.changes })], lang)].join(' · ');
}

/**
 * What a phone shares of an open connection (#477): all of it as text, to be
 * read without the link, as by someone in a train without a signal. Its
 * headline is the title of the page (connectionTitle), with how long it takes,
 * how often one changes and what is wrong, as in the head of the page. Then
 * for each ride when and where one gets on, its line and where that goes, and
 * when and where one gets off, as planned with the delay known by now; the
 * walks between them, and what is wrong where it is wrong. The link is its
 * last line, in the one text: many an app takes the link alone where it is
 * given beside it.
 *
 *     Mi., 30. Dez., 13:47 – 14:27 von Nürnberg Plärrer nach Erlangen
 *     40 min · 1 Umstieg
 *
 *     Abfahrt 13:47 Plärrer, Nürnberg
 *     Bus 10 nach Dutzendteich
 *     Ankunft 13:49 Steinbühl Bahnhof, Nürnberg
 *
 *     1 min zu Fuß
 *     Abfahrt 13:55 +8 Steinbühl, Nürnberg, Gl. 1
 *     S1 nach Bamberg
 *     Ankunft 14:19 +8 Erlangen
 *
 *     https://…/c/…
 *
 * Where one sets out or gets to on foot the time stands alone, as "Abfahrt"
 * and "Ankunft" are those of a vehicle.
 * @param data as api/connection answers, as the link has it, without the walk from where the visitor is (fromPlace); without its `rides`, as the page has it from the list, without the towns of the stops
 */
export function connectionMessage(data, url, context) {
  const { t, time, day, dayDate, lang } = context;
  const { connection, connection: { legs }, rides } = data;
  const comma = commaOf(lang);
  const wrong = troubles(data);
  const [leaves, arrives] = [connectionLeaves(connection), connectionArrives(connection)];
  // (the day is in the headline, and beside a time where another one begins)
  let dayBefore = day(leaves);
  const at = (planned, delay = null) => {
    const newDay = day(planned) !== dayBefore;
    dayBefore = day(planned);
    const late = Math.round((delay ?? 0) / 60) !== 0;
    return [newDay ? dayDate(planned) : null, late ? timeRange(time(planned), delayText(delay), lang, '', ' ') : time(planned)].filter(Boolean).join(comma);
  };
  // (the towns are with the stops of the rides, which come after the connection itself)
  const stop = ({ name }, called) => withItsTown({ name, town: called?.town ?? null }, { t });
  const onFoot = (when, place) => `${at(when)} ${withItsTown(place, { t })}`;
  const skipped = (is, { name }) => (is ? troubleSaid({ what: 'skipped', stop: name }, context) : null);

  // (a change that is missed leaves the two times apart from each other: no word of how long it takes, as in connectionHead)
  const lasting = [...wrong.values()].some(({ missed }) => missed) ? null : lasts(leaves, arrives, context).shown;
  const inShort = [lasting, t('journeys.changes', { count: connection.changes }), troubleSaid(firstTrouble(data), context)].filter(Boolean);
  const headline = [connectionTitle(data, context), isolatedEach(inShort, lang).join(' · ')];

  // one block for each ride, with the walk that leads to it
  const blocks = [];
  let number = 0;
  legs.forEach((leg, k) => {
    const goesOn = leg.rideOn && k > 0;
    if (!goesOn && (leg.kind === 'walk' ? legs[k + 1] : legs[k - 1]?.kind !== 'walk')) blocks.push([]);
    const block = blocks.at(-1);
    if (leg.kind === 'walk') {
      if (!k) block.push(onFoot(leaves, data.from));
      block.push(t('walk.minutes', { count: leg.minutes }));
      if (!legs[k + 1]) block.push(onFoot(arrives, data.to));
      return;
    }
    const stops = rides?.[number++]?.stops;
    const { cancelled, from, until, missed } = wrong.get(k);
    if (!goesOn) {
      const platform = leg.from.platform ? t('stop.platform', { platform: leg.from.platform }) : null;
      block.push(missed ? troubleSaid({ what: 'missed' }, context) : null,
        t('share.leaves', { when: at(leg.from.dep, leg.from.depDelay), stop: [stop(leg.from, stops?.[0]), platform].filter(Boolean).join(comma) }),
        skipped(from, leg.from));
    }
    block.push(firstUp(t('choice.direction', { line: lineSaid(leg.line, leg.mode, context, leg.twoKinds), to: leg.to }), lang),
      cancelled ? troubleSaid({ what: 'cancelled' }, context) : null,
      t('share.arrives', { when: at(leg.until.arr, leg.until.arrDelay), stop: stop(leg.until, stops?.at(-1)) }),
      skipped(until, leg.until));
  });
  return [...[headline, ...blocks].map((block) => block.filter(Boolean).map(withPlainMarks).join('\n')), url].join('\n\n');
}

/** The name of a stop with its town, where the name does not say it: "Bahnhof, Erlangen". */
export function withItsTown({ name, town }, { t }) {
  const shown = townToShow(name, town);
  return shown ? t('address.stopWithTown', { stop: name, town: shown }) : name;
}

/**
 * What a line on the map says of the connection a tap on it opens (#438), as
 * the list has both ends in its head already: "Bus 10, dann S1 · 13:47 –
 * 14:15", for the eye and for a screen reader.
 * @param all the connections of the list: a name they have in two kinds is said with its kind, as their badges say it
 */
export function connectionInShort(connection, all, context) {
  const { t, time, lang } = context;
  const inTwo = namesInTwo(all);
  const lines = connection.legs.filter((leg) => leg.kind === 'ride').map((leg) => lineSaid(leg.line, leg.mode, context, leg.twoKinds || inTwo.has(leg.line)));
  return `${firstUp(lines.join(`${commaOf(lang)}${t('journeys.then')} `), lang)} · ${timeRange(time(connectionLeaves(connection)), time(connectionArrives(connection)), lang, '', ' – ')}`;
}

/** The points of a way [lat, lon, …] as { lat, lon } each. */
export const pointsOf = (path) => Array.from({ length: path.length / 2 }, (_, i) => ({ lat: path[2 * i], lon: path[2 * i + 1] }));

/**
 * The way of an open connection on the map (#430): each ride with its way and
 * its stops, from where one gets on to where one gets off, and each walk
 * along its way, or straight from its one end to the other where the server
 * says none. Without its rides, as the list has it, there is none yet.
 * @param data as api/connection answers
 * @returns { rides: [{ path, mode, stops }], walks: [[{ lat, lon }, …]] }
 */
export function connectionWay({ from, to, place, connection: { legs }, rides }) {
  if (!rides) return { rides: [], walks: [] };
  const drawn = [];
  const walks = [];
  let at = legs[0].own ? place : from; // where one is before the leg
  legs.forEach((leg) => {
    if (leg.kind === 'walk') {
      const next = rides[drawn.length]?.stops[0] ?? to;
      walks.push(leg.path ? pointsOf(leg.path) : [at, next]);
      return;
    }
    const { path, stops } = rides[drawn.length];
    drawn.push({ path, mode: leg.mode, stops });
    at = stops.at(-1);
  });
  return { rides: drawn, walks };
}

/**
 * The places the map is put on as a connection opens (#430), as a flat list
 * [lat, lon, …]: all of it, as a line's – the way of each ride with its
 * stops, that of each walk, and the two stops it is between, whose marks can be
 * beside where the rides stop, or a walk away; from where the rider is, that place for the
 * first of them.
 * @param data as api/connection answers, with its rides
 */
export function wholeWay({ from, to, place, connection, rides }) {
  return [...rides.flatMap(({ path }) => path), ...connection.legs.flatMap(({ kind, path }) => (kind === 'walk' && path) || []), ...[connection.legs[0].own ? place : from, ...rides.flatMap(({ stops }) => stops), to].flatMap(({ lat, lon }) => [lat, lon])];
}

/**
 * The rides whose vehicles come from elsewhere to where one gets on, for the
 * map (#438): a trip that several connections take once, to the first stop
 * it is taken from, as from there on it is on a way one rides.
 * @param rides [{ leg, before, way }]: each as api/journeys has it, how its vehicle gets there as api/ways has it, none where its
 *   trip begins there, and the way of the ride on the map
 * @returns [{ trip, call, dep, mode, before, way }], `dep` by the timetable
 */
export function comingRides(rides) {
  const first = new Map(); // (by their trips)
  for (const { leg: { trip, mode, from: { call, dep } }, before, way } of rides) {
    if (!(first.get(trip)?.call <= call)) first.set(trip, { trip, call, dep, mode, before, way });
  }
  return [...first.values()].filter(({ before }) => before);
}

/**
 * The ways of all connections a list shows, for the map (#438): a ride that
 * several take is there once, and so is a walk. The walk from where the rider
 * is (fromPlace) begins at that place; the one from home (fromHome) is not
 * there, as nobody says where it begins.
 * @param data the list as it is shown
 * @param connections those of it that are on the map
 * @param known (rides) => { rides: [{ mode, path, stops }], walks }, the ways of a connection by its rides (ridesAsked), as api/ways
 *   has them; null where the server knows none, undefined where it has not been asked
 * @param all the whole list, whose names in two kinds are those the badges of its rows say the kind of
 * @returns { ways, next, changes: [{ station, name, mode, lat, lon }], lines, walks: [{ points, from, to }], missing } – the
 *   ways of the rides, in the order of the list, and those of the first
 *   connection; the rides whose vehicles come from elsewhere (comingRides); the stops where one gets on, changes and gets off with that, but for the two ends of the list; its lines, each with its kind, what its badge says of that, its ways, and
 *   of each of these the first connection that takes it there, { line, mode, both, ways, connections }; the
 *   walks, with the stop of the list one begins or ends at; and the rides of
 *   the connections to be asked for
 */
export function waysShown({ from, to, place }, connections, known, all = connections) {
  const ways = new Set();
  const taken = [];
  const lines = new Map(); // (by kind and name)
  const inTwo = namesInTwo(all);
  const walks = new Map(); // (by their points)
  const missing = [];
  let next = [];
  const changes = new Map(); // (by their stations)
  for (const connection of connections) {
    const { legs } = connection;
    const asked = ridesAsked(connection);
    const way = known(asked);
    if (way === undefined) missing.push(asked);
    if (!way) continue;
    if (connection === connections[0]) next = way.rides;
    let ridden = 0;
    legs.forEach(({ kind, own, path, line, mode, twoKinds: two, from: on, until: off, rideOn }, k) => {
      if (kind === 'ride') {
        if (connection === connections[0]) {
          // (one stays in a vehicle that goes on as another line)
          const stops = [...(rideOn && k ? [] : [[on, 0]]), ...(legs[k + 1]?.rideOn ? [] : [[off, 1]])];
          for (const [{ station, name }, end] of stops) {
            if (station === to.id || (station === from.id && !place) || changes.has(station)) continue;
            const { lat, lon } = way.rides[ridden].stops[end];
            changes.set(station, { station, name, mode: way.rides[ridden].mode, lat, lon });
          }
        }
        ways.add(way.rides[ridden]);
        taken.push({ leg: legs[k], before: way.before?.[ridden], way: way.rides[ridden] });
        const name = `${mode} ${line}`;
        if (!lines.has(name)) lines.set(name, { line, mode, both: Boolean(two) || inTwo.has(line), takers: new Map() });
        const { takers } = lines.get(name);
        if (!takers.has(way.rides[ridden])) takers.set(way.rides[ridden], connection);
        ridden += 1;
        return;
      }
      if (own && !place) return;
      const [begins, ends] = [ridden === 0, ridden === way.rides.length];
      const along = own ? path : way.walks[ridden];
      const points = along ? pointsOf(along) : [begins ? (own ? place : from) : way.rides[ridden - 1].stops[1], ends ? to : way.rides[ridden].stops[0]].map(({ lat, lon }) => ({ lat, lon }));
      walks.set(JSON.stringify(points), { points, ...(begins && !own ? { from } : {}), ...(ends ? { to } : {}) });
    });
  }
  return { ways: [...ways], next, coming: comingRides(taken), changes: [...changes.values()], lines: [...lines.values()].map(({ takers, ...line }) => ({ ...line, ways: [...takers.keys()], connections: [...takers.values()] })), walks: [...walks.values()], missing };
}

/**
 * What a list of connections has on the map, as places (as wholeWay): its ways and its walks (waysShown), and both of
 * its ends, from where the rider is that place.
 */
export const wholeList = ({ from, to, place }, { ways, walks }) => [
  ...ways.flatMap(({ path }) => path),
  ...[...ways.flatMap(({ stops }) => stops), ...walks.flatMap(({ points }) => points), place ?? from, to].flatMap(({ lat, lon }) => [lat, lon]),
];

/**
 * The head of an open connection: when it leaves and arrives, and below it
 * how long it takes (not where a change of it is missed, which leaves those
 * two times apart from each other), how often one changes and in how many minutes it leaves
 * or one sets off,
 * with the sign of a warning before that where one only catches a ride of it
 * because it is late, in words where no minutes follow; of a day to come,
 * that day first. In place of the minutes what is wrong with it (troubles),
 * until it is over. Below what else the head has a button to those from now:
 * opened after it has run (`ran`), with that it has, or where something is
 * wrong with it and there is no list to go back to (`alone`).
 * @param data as api/connection answers, or as the list has it without `rides`
 */
export function connectionHead(data, context, ...more) {
  const { t, time, lang, now } = context;
  const { connection } = data;
  const [leaves, arrives] = [connectionLeaves(connection), connectionArrives(connection)];
  const wrong = troubles(data);
  const long = lasts(leaves, arrives, context);
  const changes = t('journeys.changes', { count: connection.changes });
  const day = context.day(leaves) > context.day(now) ? context.dayAhead(leaves, now) : null;
  const lasting = [...wrong.values()].some(({ missed }) => missed) ? null : long;
  const said = [day && firstUp(day, lang), lasting?.said, changes].filter(Boolean);
  const shown = [day ? [day, ' · '] : null, lasting ? [lasting.shown, ' · '] : null, changes];
  const problem = connectionOver(connection, now) ? null : troubleSaid(firstTrouble(data), context);
  if (problem) {
    shown.push(' · ', h('span', { class: 'alert' }, warned(problem, context)));
    said.push(problem);
  } else if (outOfReach(connection, now) && !hasLeft(rideLeaves(firstRide(connection)), now)) {
    const { shown: words, said: spoken } = until(connection, context);
    shown.push(' · ', h('span', { class: 'alert' }, words));
    said.push(spoken);
  } else {
    const when = hasLeft(leaves, now) ? { shown: [], said: '' } : until(connection, context);
    const late = needingDelay(data, wrong, context).size > 0;
    if (late || when.said) shown.push(' · ');
    if (late) {
      shown.push(iconOf(mdiAlert, { class: 'icon sign', 'data-said': t('journeys.onlyLate') }), when.said ? null : t('journeys.onlyLate'));
      said.push(t('journeys.onlyLate'));
    }
    if (when.said) {
      shown.push(h('b', {}, when.shown));
      said.push(when.said);
    }
  }
  return panelHead(timeRange(time(leaves), time(arrives), lang, '', ' – '),
    h('p', { class: 'facts connection-facts' }, h('span', { 'aria-hidden': 'true' }, shown), h('span', { class: 'spoken' }, said.join(commaOf(lang)))), ...more,
    context.ran ? h('p', { class: 'ran' }, t('connection.ran')) : null,
    context.ran || (problem && context.alone) ? h('button', { type: 'button', class: 'retry from-now', 'data-focus': 'from-now' }, t('connection.fromNow')) : null);
}

/**
 * An open connection as one timeline (#430): the stops where one gets on,
 * changes and gets off as the details of a trip have theirs, each with its
 * time, its delay as a sum and its platform; between them each ride, on the
 * rail in the colour of its kind, with its badge and where it goes, how many
 * stops and minutes; each walk on a dashed rail with the minutes left to
 * change after it; and at a stop where one changes those minutes beside the
 * same dashes, as one is on foot there too: so the rail is one line from the
 * first stop to the last. What is wrong has its sign on that line, beside the
 * words for it (railSign). A vehicle one stays in as it goes on as another
 * line has one row for the stop. Once it is over nothing of it is a warning
 * any more. While one is under way the first row that has not passed is the
 * current step, for those who do not see that the ones before it are grey.
 *
 * What a row opens is in its data, for the page: a stop its departures
 * (data-station), where one gets off those from the arrival there while it is
 * to come (data-arrival, #428), a ride its trip (data-ride, which of them).
 * @param data as api/connection answers; without `rides`, as the list has it, until that is there
 * @param context { change, favourite } beside what departures take: the rider's minutes to change, and whether a stop is a favourite
 */
export function connectionTimeline(data, context) {
  const { t, time, lang, now, change } = context;
  const { connection, rides } = data;
  const live = context.live && !connectionByTimetable(connection, now);
  const { legs } = connection;
  const wrong = troubles(data);
  const late = needingDelay(data, wrong, context);
  const comma = commaOf(lang);
  const over = connectionOver(connection, now);
  /** The sign of what is wrong, on the rail: where it is tight a warning, where it does not work a cross; its words are beside it. */
  const railSign = (what) => (what && !over ? iconOf(what === 'tight' ? mdiAlert : mdiCloseThick, { class: `icon rail-sign ${what}` }) : null);
  const alert = over ? 'more' : 'more alert';
  const track = (what, half = '') => (what ? h('span', { class: `track${half}${what === 'walk' ? ' walk' : ''}`, 'data-mode': what === 'walk' ? null : kindOf(what) }) : null);

  /** That the change to a ride leaves fewer minutes than the rider wants. */
  const isTight = ({ change: left }) => left !== null && left < change;

  /** The minutes to change before a ride, shown and said, and below them that it is not to be missed (missedSaid), while it is to come: null where there is nothing to say of them. */
  const changeOf = (k, walked) => {
    const gap = minutesToChange(k, walked);
    const missed = gap && !gap.missed && rideLeaves(legs[k]) >= now ? missedSaid(legs[k], context, true) : null;
    return missed ? { ...gap, below: h('span', { class: 'missed' }, missed.shown), said: [gap.said, missed.said].join(betweenSentences(context)) } : gap;
  };
  const minutesToChange = (k, walked) => {
    const leg = legs[k];
    if (leg?.kind !== 'ride' || leg.change === null || leg.rideOn || !wrong.get(k).promised) return null;
    if (wrong.get(k).missed) return { missed: true, sign: 'failed', shown: t('connection.missed'), said: t('connection.missed') };
    // (few minutes are a warning until it leaves)
    if (isTight(leg)) return { sign: rideLeaves(leg) >= now ? 'tight' : null, shown: `${t('arrival.short', { count: leg.change })} ${t('arrival.change')}`, said: t('arrival.shortSaid', { count: leg.change }) };
    return { shown: walked ? t('connection.then', { count: leg.change }) : t('connection.change', { count: leg.change }), said: [walked ? t('journeys.then') : null, t('arrival.said', { count: leg.change })].filter(Boolean).join(' ') };
  };
  const past = (at) => (at < now ? ' past' : '');
  let current = connectionLeaves(connection) < now && !over;
  /** That a row is the current step, of the first that has not passed. */
  const step = (at) => {
    if (!current || at < now) return null;
    current = false;
    return 'step';
  };

  const walkRow = (leg, k) => {
    const next = changeOf(k + 1, true);
    const metres = t('walk.metres', { metres: leg.metres });
    const until = legs[k + 1] ? rideLeaves(legs[k + 1]) : connectionArrives(connection);
    return h('div', { class: `row walk${past(until)}`, 'aria-current': step(until) }, h('span', { class: 'rail' }, track('walk'), railSign(next?.sign)),
      h('span', { class: 'what', 'aria-hidden': 'true' },
        h('span', { class: 'top' }, iconOf(mdiWalk), h('span', {}, t('walk.minutes', { count: leg.minutes })), h('span', { class: 'more' }, ` · ${metres}`)),
        next ? h('span', { class: next.missed ? alert : next.sign ? 'more why' : 'more' }, next.shown) : null, next?.below),
      h('span', { class: 'spoken' }, [t('walk.said', { count: leg.minutes }), metres, next?.said].filter(Boolean).join(comma)));
  };

  /** Where the rider is, at its beginning (fromPlace): no stop to open. */
  const ownRow = (at) => h('div', { class: `row stop own${past(at)}`, 'aria-current': step(at) }, h('span', { class: 'rail' }, track('walk', ' down'), h('span', { class: 'here' })),
    h('span', { class: 'time' }, time(at)), h('span', { class: 'delay' }), h('span', { class: 'name' }, t('place.mine')), h('span', { class: 'platform' }));

  const changeRow = (leg, gap) => h('div', { class: `row change${past(rideLeaves(leg))}`, 'aria-current': step(rideLeaves(leg)) }, h('span', { class: 'rail' }, track('walk'), railSign(gap.sign)),
    // (that it is missed is read out as it stands there, the minutes in words)
    gap.missed ? h('span', { class: 'what' }, h('span', { class: alert }, gap.shown)) : [h('span', { class: `what more${gap.sign ? ' why' : ''}`, 'aria-hidden': 'true' }, gap.below ? [h('span', {}, gap.shown), gap.below] : gap.shown), h('span', { class: 'spoken' }, gap.said)]);

  // (that one only catches it because it is late has the sign, unless the change to it is tight: that has it, until the ride
  // leaves)
  const rideRow = (leg, k, number) => {
    const { cancelled } = wrong.get(k);
    const line = lineSaid(leg.line, leg.mode, context, leg.twoKinds);
    const count = t('facts.stops', { count: leg.until.call - leg.from.call });
    const long = lasts(rideLeaves(leg), rideArrives(leg), context);
    const said = [t('choice.direction', { line, to: leg.to }), ...(cancelled ? [t('trip.cancelled')] : [count, long.said]), late.has(k) ? t('journeys.onlyLate') : null].filter(Boolean).join(comma);
    return h('button', { type: 'button', class: `row ride${past(rideArrives(leg))}${cancelled ? ' cancelled' : ''}`, 'data-ride': number, 'data-focus': `ride ${number}`, 'aria-current': step(rideArrives(leg)) }, h('span', { class: 'rail' }, track(leg.mode), railSign(cancelled ? 'failed' : late.has(k) && !isTight(leg) ? 'tight' : null)),
      h('span', { class: 'what', 'aria-hidden': 'true' },
        h('span', { class: 'top' }, lineBadge(leg.line, leg.mode, context, leg.twoKinds), h('span', { class: 'to' }, towards(leg.to))),
        cancelled ? h('span', { class: alert }, t('trip.cancelled')) : h('span', { class: 'more' }, `${count} · ${long.shown}`),
        late.has(k) ? h('span', { class: 'more why' }, t('connection.lateWhy', { line, count: Math.round(leg.from.depDelay / 60) })) : null),
      h('span', { class: 'spoken' }, firstUp(said, lang)), iconOf(mdiChevronRight));
  };

  // the rows in their order: { node }, or { stop, … }, drawn once all the stops are known (their towns, townsAlong)
  const rows = [];
  /** What is known of a stop beside its name: from the trip of its ride, or as one of the two ends. */
  const stopOf = (at, called) => ({ town: null, ...(called ?? [data.from, data.to].find(({ id }) => id === at.station)), id: at.station, name: at.name });
  let number = 0;
  legs.forEach((leg, k) => {
    const [before, after] = [legs[k - 1], legs[k + 1]];
    if (leg.kind === 'walk') {
      if (leg.own) rows.push({ node: ownRow(connectionLeaves(connection)) });
      else if (!before) rows.push({ stop: data.from, at: connectionLeaves(connection), down: 'walk' });
      rows.push({ node: walkRow(leg, k) });
      if (!after) rows.push({ stop: data.to, at: connectionArrives(connection), up: 'walk' });
      return;
    }
    const called = rides?.[number]?.stops;
    const { cancelled, from, until } = wrong.get(k);
    // (one stays in the vehicle that goes on: the row where it came to the stop is the one it leaves from)
    if (!(leg.rideOn && before)) {
      const gap = before?.kind === 'ride' ? changeOf(k, false) : null;
      if (gap) rows.push({ node: changeRow(leg, gap) });
      rows.push({ stop: stopOf(leg.from, called?.[0]), at: rideLeaves(leg), planned: leg.from.dep, delay: leg.from.depDelay, own: leg.mode, platform: leg.from.platform, call: leg.from.call, skipped: from, off: cancelled, up: before ? 'walk' : null, down: leg.mode });
    }
    rows.push({ node: rideRow(leg, k, number) });
    rows.push({ stop: stopOf(leg.until, called?.at(-1)), at: rideArrives(leg), planned: leg.until.arr, delay: leg.until.arrDelay, own: leg.mode, platform: leg.until.platform, call: leg.until.call, trip: leg.trip, skipped: until, off: cancelled, up: leg.mode, down: after?.rideOn ? after.mode : after ? 'walk' : null });
    number++;
  });

  const towns = townsAlong(rows.flatMap(({ stop }) => (stop ? [stop] : [])));
  let i = -1;
  const stopRow = ({ stop, at, planned, delay, own = stop.modes?.[0], platform, call, trip, skipped, off, up, down }) => {
    const town = towns[++i];
    const favourite = context.favourite?.(stop) ?? false;
    const gone = skipped || off;
    // (where one sets out or gets to on foot there is no delay)
    const sum = planned === undefined || gone ? h('span', { class: 'delay' }) : live && (delay === null || delay === undefined) ? unknownDelay(context) : delaySum(planned, delay, context);
    const said = stopSaid(stop.modes, own, favourite, context);
    return h('button', { type: 'button', class: `row stop${past(at)}${skipped ? ' cancelled' : ''}${off ? ' off' : ''}${town ? ' in-town' : ''}`, 'data-station': stop.id, 'data-call': call ?? '', 'data-arrival': trip && !gone && at >= now ? `${trip} ${call}` : null, 'data-focus': `stop ${i}`, 'aria-current': step(at) },
      h('span', { class: 'rail' }, track(up, ' up'), track(down, ' down'), railSign(skipped ? 'failed' : null) ?? stopSign(stop.modes, own, favourite)),
      h('span', { class: 'time' }, time(at)), sum,
      h('span', { class: 'name', title: stop.name }, town ? [h('span', { class: 'stop' }, stop.name), h('span', { class: 'town' }, town)] : stop.name),
      said ? h('span', { class: 'spoken' }, said) : null,
      h('span', { class: skipped && !over ? 'platform alert' : 'platform' }, skipped ? t('stop.skipped') : platform ? t('stop.platform', { platform }) : ''));
  };
  return h('ul', { class: 'rows connection' }, rows.map((row) => h('li', {}, row.node ?? stopRow(row))));
}

/**
 * The band at the foot of the details of a stop, over its departures as they
 * scroll, that leads to the connections: to it, and from it, each a button of
 * its own with its sign. Not with the name of the stop, which is long at
 * times and in the head above them: that is spoken.
 */
export function whereBand(context, name) {
  const { t } = context;
  const [to, from] = waysSaid(context, name);
  const way = (text, said) => [h('span', { class: 'way' }, text, h('small', {}, t('where.what'))), h('span', { class: 'spoken' }, said)];
  return h('div', { class: 'timetable-head where-foot' },
    h('button', { type: 'button', class: 'way-to', 'data-focus': 'whence' }, iconOf(mdiLocationEnter), way(t('where.to'), to)),
    h('button', { type: 'button', class: 'way-from', 'data-focus': 'where' }, iconOf(mdiLocationExit), way(t('where.from'), from)));
}
const waysSaid = ({ t, lang }, name) => [t('journeys.to', { stop: name }), firstUp(t('board.from', { stop: name }), lang)];

/** The same two for the keyboard and a screen reader, right after the head: the band is after all departures. */
export const whereKeys = (context, name) => waysSaid(context, name).map((said, k) => h('button', { type: 'button', class: `timetable-key ${['whence', 'where'][k]}-key spoken`, 'data-focus': `${['whence', 'where'][k]}-key` }, said));

/**
 * The head of the connections from a stop to another: the two in a box, start
 * above destination, each a button that asks for another one, and beside it
 * one that swaps them; the start is the rider's own place where the list is
 * from there (fromPlace). Below them in the box what it is for, which opens a
 * window to choose it in, and where that is not now a button that goes back to
 * now (#470). Beside that a button for what the list is searched with (#457),
 * with a dot where a rider has set any of it, and below the box what of it may
 * leave out a connection (searchedWith); and where the
 * nearest stop to the rider is further than their longest walk, so much, with a sign that
 * draws the eye to it (#449). The heading is spoken only: the box says it to those who
 * see it; seen as well where no way back stands above the box (`alone`).
 * Last why it is a list from now: the connection that was shared has run
 * (`ran`), or the time that was chosen is over, or the last one of that night has left (`over`).
 * @param data { from: { name, town }, to: { name, town }, place, farther, beyond }
 * @param context { change, pace, walk, without, alone, when, ran, over }
 */
export function journeysHead(data, context, ...more) {
  const { from, to, place, farther, beyond } = data;
  const { t } = context;
  const when = whenSaid(context.when, context);
  const { change = CHANGE_DEFAULT, walk = WALK, pace = PACE, without = [] } = context;
  const set = change !== CHANGE_DEFAULT || walk !== WALK || pace !== PACE || without.length > 0;
  const townOf = ({ name, town }) => townToShow(name, town);
  const said = (stop) => (townOf(stop) ? t('address.stopWithTown', { stop: stop.name, town: townOf(stop) }) : stop.name);
  const named = (stop) => (townOf(stop) ? h('span', { class: 'name in-town' }, h('span', { class: 'stop' }, stop.name), h('span', { class: 'town' }, townOf(stop))) : h('span', { class: 'name' }, stop.name));
  const end = (which, label, ...shown) => h('button', { type: 'button', class: `end ${which}`, 'aria-label': label, 'data-focus': which }, shown);
  return h('div', { class: 'panel-head' }, h('h1', { class: context.alone ? null : 'spoken' }, t('journeys.to', { stop: said(to) })),
    h('div', { class: 'ends' },
      h('div', { class: 'ends-box' }, h('div', { class: 'two' },
        place ? end('start', t('journeys.startSaid', { stop: t('place.mine') }), h('span', { class: 'here' }), h('span', { class: 'name' }, t('place.mine'))) : end('start', t('journeys.startSaid', { stop: said(from) }), h('span', { class: 'ring' }), named(from)),
        end('goal', t('journeys.goalSaid', { stop: said(to) }), iconOf(mdiMapMarker), named(to))),
      h('div', { class: 'when-row' },
        h('button', { type: 'button', class: 'when-open', 'aria-haspopup': 'dialog', 'aria-label': t('journeys.change', { what: when.said }), 'data-focus': 'when' }, iconOf(mdiClockOutline), h('span', { class: 'says' }, when.shown), iconOf(mdiChevronDown, { class: 'icon down' })),
        context.when ? h('button', { type: 'button', class: 'to-now', 'aria-label': t('leave.now'), 'data-focus': 'to-now' }, t('leave.toNow')) : null)),
      h('button', { type: 'button', class: 'swap', 'aria-label': t('journeys.swap'), title: t('journeys.swap'), 'data-focus': 'swap' }, iconOf(mdiSwapVertical)),
      h('button', { type: 'button', class: set ? 'tune set' : 'tune', 'aria-haspopup': 'dialog', 'aria-label': t('travel.open'), title: t('travel.open'), 'data-focus': 'tune' }, iconOf(mdiTune))),
    searchedWith(context),
    farther ? h('p', { class: 'farther' }, iconOf(mdiInformationOutline), h('span', {}, beyond ? t('place.beyond', { count: farther }) : t('place.farther', { count: farther }))) : null,
    ...more,
    context.ran ? h('p', { class: 'ran' }, t('connection.gone', { time: context.time(context.ran) })) : null,
    context.over ? h('p', { class: 'ran' }, overSaid(context.over, context)) : null);
}

// ---------- the lines of a stop ----------

/**
 * The badge of a line that leads to it, with the sign in it that says so, as
 * at the top of a trip (#147): a link to its page, which the page opens in
 * its details instead, by what data-line says of it.
 * @param line { name, mode, agency, at, path } as api/departures?list=lines has it
 */
export function lineLink(line, context) {
  const label = context.t('line.open', { line: lineSaid(line.name, line.mode, context) });
  const { name, mode, agency, at } = line;
  return h('a', { class: 'to-line', href: line.path, 'aria-label': label, title: label, 'data-line': JSON.stringify({ name, mode, agency, at }) },
    badge(line.name, line.mode, iconOf(mdiChevronRight)));
}

/**
 * Every line of a stop with each way it goes from there and its next
 * departure (#255), under the kinds where there are several: the badge of
 * the line, which leads to it, beside its ways. A way with no departure in
 * the next 24 hours says so where the minutes stand and opens nothing. Below
 * each way, how often it leaves there that way now and when last today
 * (#289); after the lines, the towns they go to.
 * @param board as api/departures?list=lines answers, with `lines`
 */
export function lineLists(board, context) {
  const { t, times } = context;
  const lines = board.lines ?? [];
  // (what each way does on the service day, not where that is over, as of an answer held from the day before: the day of the
  // answer the lines came with, which can be older than the stop's, app.js takeAnswer, #375. Of another day than the
  // stop's, theirs is over, connection or not: they say nothing of today, shown at once on the switch as they are)
  const day = board.linesDay ?? board.today;
  const otherDay = Boolean(board.linesDay && board.today && board.linesDay.date !== board.today.date);
  const today = !otherDay && dayHolds(day?.date, day?.last, context);
  // (from an arrival, #428: the arrival first, and each way's next departure from it with the minutes it leaves to change)
  const arrival = arrivalOf(board, context);
  const first = arrival ? h('ul', { class: 'rows departures arrival-list' }, h('li', { class: 'arrival' }, arrivalRow(arrival, context))) : null;
  const changeOf = (departure) => (arrival?.state === 'ahead' ? changeRows([departure], arrival, context.change, context.now)[0] ?? null : null);
  if (!lines.length) return [first, h('p', { class: 'panel-empty' }, t('departures.none'))].filter(Boolean);
  const signed = lines.some((line) => line.ways.some((way) => way.departure?.warnings.length > 0));
  const kinds = [...new Set(lines.map((line) => kindOf(line.mode)))];
  // (each way with how often it leaves here that way now, and when last today, #289)
  // (one whose next departure has left, GONE_S, rests until the server says which is next: not "not in 24 h"; where the
  // connection is lost, the next of those held for that after it comes up, nextOfWay)
  const way = (line, { to, facts, ...held }) => {
    const departure = nextOfWay(held, context.now, context.lost);
    return h('li', {}, departure && !leftAlready(departure, context.now)
      ? departureRow({ ...departure, line: line.name, mode: line.mode }, signed, context, true, false, changeOf(departure))
      : h('div', { class: `row departure times-${times} by-line resting` },
        h('span', { class: 'name', title: to }, to),
        // (that none leaves in the next 24 hours, as long as the page knows: not beyond the two hours it holds of an answer
        // while the connection is lost, #375)
        departure || context.laterKnown === false || otherDay ? null : h('abbr', { class: 'later', title: t('lines.laterLong') }, t('lines.later'))),
    facts && today ? h('p', { class: 'line-facts' }, todayText(facts, context)) : null);
  };
  const towns = board.towns?.towns ?? [];
  return [first, ...kinds.flatMap((kind) => [
    kinds.length > 1 ? h('h2', { class: 'rows-head' }, t(`mode.${kind}`)) : null,
    h('ul', { class: `line-rows${signed ? ' signed' : ''}` }, lines.filter((line) => kindOf(line.mode) === kind).map((line) =>
      h('li', {}, lineLink(line, context), h('ul', {}, line.ways.map((one) => way(line, one)))))),
  ]),
  // (where the connection is lost: that the next departures come once it is back)
  context.lost ? whenBack(context) : null,
  // (the towns its lines go to, the nearest first)
  towns.length ? h('p', { class: 'lines-towns' }, towns.length === 1 && !board.towns.more ? t('facts.townsOne', { town: towns[0] })
    : board.towns.more ? t('facts.townsMore', { towns: isolatedEach(towns, context.lang).join(commaOf(context.lang)), count: board.towns.more }) : t('facts.towns', { towns: context.list(towns) })) : null,
  ].filter(Boolean);
}

/**
 * The chip beside the switch of a stop that says which lines its next
 * departures are of and opens the sheet to choose them (#164): "Filter"
 * while it shows every line (#255: "All lines" is the list beside it), or
 * "only" and the one direction chosen, the badge of its line as the
 * departures have it and the name of the direction, or how many where they
 * are several: the departures below name them. With a cross that shows all
 * again.
 * @param chosen the directions chosen, each with its `name` (directionName in app.js), and `both` where its badge
 *   says its kind (lineBadge)
 */
export function choiceChip(chosen, context) {
  const { t } = context;
  const parts = !chosen.length
    ? [h('span', {}, t('choice.filter'))]
    : chosen.length === 1 ? [h('span', { class: 'only' }, t('choice.only')), lineBadge(chosen[0].line, chosen[0].mode, context, chosen[0].both), h('span', {}, chosen[0].name)]
      : [h('span', {}, t('choice.several', { count: chosen.length }))];
  // (a line named by a number said with its kind, as a tram 4 and a bus 4 may go to the same place)
  const label = chosen.length ? `${t('choice.only')} ${chosen.map((direction) => `${lineSaid(direction.line, direction.mode, context)} ${direction.name}`).join(commaOf(context.lang))}` : t('choice.filter');
  return h('span', { class: `choice${chosen.length ? ' chosen' : ''}` },
    h('button', { type: 'button', class: 'choice-open', 'aria-label': label, 'aria-haspopup': 'dialog', title: t('choice.title') }, iconOf(mdiFilterVariant), parts),
    chosen.length ? h('button', { type: 'button', class: 'choice-clear', 'aria-label': t('choice.clear'), title: t('choice.clear') }, iconOf(mdiClose)) : null,
  );
}

/** The views of a stop (#255): its next departures, and every line with when it next leaves each way. */
export const VIEWS = ['departures', 'lines'];

/**
 * The line below the name of a stop: the switch between its next departures
 * and all its lines, with the departures the chip of the lines they are of.
 * What makes the details the board is not here but in their corner (app.js,
 * "the board"): it changes what the details are, not what they show. A
 * board has no switch (view null), as it shows the departures alone:
 * "Departures" and the chip; on a screen on a wall set up for one purpose,
 * as at a platform, not even the chip (null), as nobody is to choose there.
 * @param view what is shown, of VIEWS, or null
 * @param chip the chip (choiceChip), or null
 */
export function departuresSub(view, chip, context) {
  const { t } = context;
  if (!view && !chip) return h('p', { class: 'sub' }, t('departures.title'));
  const names = { departures: t('view.departures'), lines: t('view.lines') };
  const label = view
    ? h('span', { class: 'view-switch', role: 'group', 'aria-label': t('view.label') },
      VIEWS.map((one) => h('button', { type: 'button', 'aria-pressed': String(one === view), 'data-view': one }, names[one])))
    : h('span', {}, t('departures.title'));
  return h('p', { class: 'sub with-choice' }, label, view === 'lines' ? null : chip);
}

/**
 * The name of a stop as the heading of its details, with its town below it
 * where the name does not say it (#254), as the search and the stops of a
 * trip show it (townToShow in stops.js).
 * @param town the town it is in, null where none is known
 */
export function stopHeading(name, town) {
  const shown = townToShow(name, town);
  return shown ? [h('span', { class: 'stop' }, name), h('span', { class: 'town' }, shown)] : name;
}

/**
 * The head of the details: the name of what they are of, as the main heading
 * of the page while they are open (#254), and what follows it.
 */
export const panelHead = (heading, ...more) => h('div', { class: 'panel-head' }, h('h1', {}, heading), more);

/**
 * What the timetable data gives a bus as, where the page shows it as a bus
 * from the tracks at its stops (#358): "Laut Fahrplandaten eine Tram", of a
 * line some of whose trips only "teils".
 * @param listed { modes, partly } of a line, or of a trip with its one mode
 */
export const listedText = ({ modes, partly }, { t }) => {
  const kind = modes.length > 1 ? 'both' : modes[0] === 'subway' ? 'subway' : 'tram';
  return partly ? t(`kind.listedPartly.${kind}`) : t(`kind.listed.${kind}`);
};

/**
 * The (i) behind the kind of a line or trip that the timetable data gives
 * as another (#358), named with what it gives; it opens why (app.js). Sent
 * hidden, like the heart and the share button: it does something only once
 * the script runs, which shows it. None behind a long-distance bus, which it
 * gives as a bus: that is one, and nothing to explain.
 */
export const kindInfo = (listed, context) => {
  if (listed.modes.every((mode) => mode === 'bus')) return null;
  const said = listedText(listed, context);
  return h('button', { type: 'button', class: 'kind-info', hidden: true, 'aria-haspopup': 'dialog', 'aria-label': said, title: said }, iconOf(mdiInformationOutline));
};

// ---------- what the timetable says beyond the minute (#289) ----------

/**
 * How often, in words (server/lib/facts.js): "alle 10 Min.", "spätestens
 * alle 4 Min.", "stündlich", "zweimal pro Stunde".
 * @param often { every } | { atMost } | { perHour: [few, many] } | { none }
 */
export function oftenText(often, { t }) {
  if (often.every !== undefined) {
    if (often.every % 60 !== 0) return t('facts.every', { count: often.every });
    return often.every === 60 ? t('facts.hourly') : t('facts.everyHours', { count: often.every / 60 });
  }
  if (often.atMost !== undefined) return t('facts.atMost', { count: often.atMost });
  if (often.none) return t('facts.none');
  const [few, many] = often.perHour;
  if (few === 0) return t('facts.perHourAtMost', { count: many });
  return few === many ? t('facts.perHour', { count: few }) : t('facts.perHourRange', { few, many });
}

/**
 * A whole hour as a clock says it, "19 Uhr", "7 PM"; where the language says
 * the hour by its number alone (en-GB: "19"), as the time "19:00". Midnight
 * at the end of a stretch of hours is its 24th hour where the clock counts
 * so: "20–24 Uhr".
 * @param end whether it ends a stretch
 * @param context { hour, time }: the hour and the time of day of a moment
 */
function hourParts(epoch, { hour, time }, end = false) {
  const said = hour(epoch);
  const [, digits, rest] = /^0?(\d+)(.*)$/.exec(/^\d+$/.test(said) ? time(epoch) : said) ?? [null, said, ''];
  // (a clock of 24 hours, which has neither AM nor PM)
  return [end && digits === '0' && !/[ap]\.?\s?m\b/i.test(rest) ? '24' : digits, rest];
}

/**
 * Whether what stands after an hour says the half of the day: "AM", Greek
 * "π.μ.", Arabic "ص". Told by what it says twelve hours on or back, where a
 * word like "Uhr" stays the same; both ways, as a change of the clocks can
 * bring the same half twelve hours on.
 */
const saysHalf = (rest, epoch, context) => /[ap]\.?\s?m\b/i.test(rest) || [12, -12].some((hours) => withoutMinutes(hourParts(epoch + hours * 3600, context)[1]) !== withoutMinutes(rest));
// (":00" where a clock has no word after the hour: where the clocks change by half an hour it can say ":30" twelve hours on)
const withoutMinutes = (rest) => rest.replace(/^\D\d+/, '');

/** A whole hour as a clock says it (hourParts). */
export const hourText = (epoch, context) => hourParts(epoch, context, true).join('');

/** A stretch of whole hours: "5–7 Uhr", "20–24 Uhr", "11 AM–1 PM". */
export function hoursText(from, to, context) {
  const { lang } = context;
  const [a, aRest] = hourParts(from, context);
  const [b, bRest] = hourParts(to, context, true);
  // (what both say after the hour once: " Uhr", and " AM" within one half of the day; a time, "20:00" or Danish "20.00", in full)
  const once = aRest === bRest && !/^\D\d/.test(aRest) && (!saysHalf(aRest, from, context) || to - from < 12 * 3600);
  return once ? timeRange(a, b, lang, bRest) : timeRange(`${a}${aRest}`, `${b}${bRest}`, lang);
}

// (the first letter of a text as a capital, or small, by the rules of its language: Turkish "ilk" is "İlk", "İlk" is "ilk")
export const firstUp = (text, lang) => text.charAt(0).toLocaleUpperCase(lang) + text.slice(1);
export const firstDown = (text, lang) => text.charAt(0).toLocaleLowerCase(lang) + text.slice(1);

// (a short part of a line kept whole where the line breaks, "letzte Fahrt 01:04" not after "letzte")
const whole = (text) => text.replace(/ /g, '\u00a0');

/** The date after a date, as the timetable writes them: yyyymmdd. */
const dayAfter = (date) => new Date(Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8) + 1)).toISOString().slice(0, 10).replaceAll('-', '');

/** The date of a moment where the area is, as the timetable writes dates: yyyymmdd. */
const dateOf = (epoch, { day }) => day(epoch).replaceAll('-', '');

/**
 * Whether what an answer says of its service day still holds at the
 * context's `now`, as the server counts days (facts.js dayOf): on that date,
 * and after midnight while its last departure is still to come. What the page
 * holds while the connection is lost says "heute" of a day that can be over:
 * it goes then (#375). An answer that comes as the details are open is of the
 * server's day, the next one moments away: it holds.
 * @param date the service day, yyyymmdd; none: it holds
 * @param last its last departure, in epoch seconds, or null where nothing left that day
 */
export function dayHolds(date, last, context) {
  if (!date || !context.lost) return true;
  const today = dateOf(context.now, context);
  return today <= date || (today === dayAfter(date) && last !== null && last !== undefined && context.now <= last);
}

/**
 * What runs now, of a line or of a line at a stop, in a line of the details:
 * how often in the hour it is and until when that holds, and the last trip
 * of the service day; before the first, the first; after the last, that
 * none comes any more.
 * @param day { first, last, runs } of the service day (facts.js), null where nothing runs that day
 * @param context { t, time, hour, now, lang }: lang is the language of the texts, for their capitals
 * @param stop the stop these are of, which the line then names first, or null where it is the stop shown
 */
export function todayText(day, context, stop = null) {
  const { t, time, now, lang } = context;
  const run = day && day.first !== null && now >= day.first && now <= day.last ? day.runs.find(({ from, to }) => from <= now && now < to) : null;
  const said = !day || day.first === null ? t('facts.noneToday')
    : now > day.last ? t('facts.overToday')
      : [
        now < day.first ? whole(t('facts.first', { time: time(day.first) })) : null,
        run ? t('facts.until', { often: oftenText(run, context), until: hourText(run.to, context) }) : null,
        whole(t('facts.last', { time: time(day.last) })),
      ].filter(Boolean).join('\u00a0· ');
  // (where the figures are of, where that is not the stop shown: a line's last trip at its busiest stop is not that at the next)
  return firstUp(stop ? t('facts.fromStop', { stop, said: firstDown(said, lang) }) : said, lang);
}

/**
 * The line below the name of a stop that says what leaves it on the service
 * day: how many lines, of how many, and from when to when, or that something
 * leaves it at any hour (#436).
 * @param today { first, last, allDay, lines, all } as api/departures has it, or null
 */
export function stopToday(today, context) {
  const { t, time } = context;
  // (not of a day that is over, as of an answer held from the day before, #375)
  if (!today || !dayHolds(today.date, today.last, context)) return null;
  // (of how many, where some of its lines do not run today: their badges are all under "Alle Linien")
  // (with the stops close by, as a list from an arrival has them, #428: of those all together)
  const lines = today.nearby ? t('facts.linesNearby', { count: today.lines })
    : (today.all ?? today.lines) > today.lines ? t('facts.linesOfToday', { count: today.lines, all: today.all }) : t('facts.linesToday', { count: today.lines });
  const said = today.first === null ? t('facts.stopNone')
    : today.allDay ? t('facts.stopAllDay', { lines }) : t('facts.stopToday', { lines, first: time(today.first), last: time(today.last) });
  return h('p', { class: 'facts' }, said);
}

/** The days of a week as their timetable groups them: "Mo, Fr", "Di–Do", Monday first, a run of three or more as a range. */
export function daysText(dates, { weekday, lang }) {
  return dayParts(dates, weekday).join(commaOf(lang));
}

/** The parts of daysText, each of which stays on one line. */
function dayParts(dates, weekday) {
  // (noon of each day in the area, whose weekday it is; dates as yyyymmdd)
  const days = dates.map((date) => {
    const noon = Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8), 12) / 1000;
    return { name: weekday(noon), order: (new Date(noon * 1000).getUTCDay() + 6) % 7 };
  }).sort((a, b) => a.order - b.order);
  const parts = [];
  for (let k = 0; k < days.length;) {
    let end = k;
    while (end + 1 < days.length && days[end + 1].order === days[end].order + 1) end++;
    if (end - k >= 2) parts.push(`${days[k].name}–${days[end].name}`);
    else for (let j = k; j <= end; j++) parts.push(days[j].name);
    k = end + 1;
  }
  return parts;
}

/**
 * The hours of a kind of day as the timetable at a stop has them (#316):
 * every hour from that of its first departure to that of its last a line,
 * the hour and the minutes of its departures ("8  01 21 41"); where it is the
 * kind of day today is, the hour `now` is in marked.
 * @param group a kind of day of facts.ways[].week (`departures` in minutes from `start`, the start of the first of its days)
 * @returns [{ from, times, minutes, now }]: the hour and its departures as epoch seconds, and their minutes of the hour
 */
export function hourLines(group, now, today) {
  const { departures, start: base } = group;
  if (!departures?.length || base === undefined) return [];
  const lines = [];
  for (let hour = Math.floor(departures[0] / 60); hour <= Math.floor(departures.at(-1) / 60); hour++) {
    const from = base + hour * 3600;
    const its = departures.filter((minute) => minute >= hour * 60 && minute < hour * 60 + 60);
    // (minutes of the day's own clock: of an epoch they would be off by half an hour where the zone is)
    lines.push({ from, times: its.map((minute) => base + minute * 60), minutes: its.map((minute) => minute % 60), now: today && now >= from && now < from + 3600 });
  }
  return lines;
}

/** The hour of a line of hours as the timetable at a stop writes it: "8", "0"; with the half of the day where the clock has one, "8 AM". */
export function hourLabel(epoch, context) {
  const [digits, rest] = hourParts(epoch, context);
  return saysHalf(rest, epoch, context) ? `${digits}${rest}` : digits;
}

/**
 * The timetable of a line after its stops (#289), the way it goes that its
 * stops show: of the coming days, by their kind as a timetable has them
 * (Mo–Fr, Sa, So, apart where the first or last trip differs), two lines
 * each: its first and last trip, and the longest stretch of hours one set of
 * words holds for, else how many trips it makes. Below each, folded away, its
 * hours as the timetable at a stop has them (hourLines); one kind of day open
 * at a time, opened and closed by its own head (a disclosure, which works
 * without the script); folded, the hours are in the page all the same. Then how long it takes from end to end, its stops, its
 * towns. Its heading stands before it, not in it: below a long list of
 * stops it waits at the foot of the details while they scroll, as the way
 * down to it (style.css, app.js).
 * @param facts as api/line has them (`facts`), or none
 * @param context { t, time, hour, weekday, list }
 * @param way which of its ways (facts.ways)
 * @param open the kinds of day whose hours are shown, by their dates joined with commas
 * @param mode the line's kind of transport, whose colour marks the hour it is
 * @returns [its heading, the timetable], or null
 */
export function lineTimetable(facts, context, way = 0, open = new Set(), mode = null) {
  const { t, time, list, now } = context;
  const week = facts?.ways?.[way]?.week;
  if (!week?.length) return null;
  const { stop } = facts.ways[way];
  // (the service day it is: that of the answer while it holds, then the page's own, #375)
  const today = dayHolds(facts.date, facts.last, context) ? facts.date : dateOf(now, context);
  const order = (group) => Math.min(...group.dates.map((date) => (new Date(Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8))).getUTCDay() + 6) % 7));
  const groups = [...week].sort((a, b) => order(a) - order(b));
  const often = (group) => {
    if (group.often) return t('facts.during', { hours: hoursText(group.often.from, group.often.to, context), often: oftenText(group.often, context) });
    if (!group.trips) return null;
    const [few, many] = group.trips;
    return few === many ? t('facts.trips', { count: few }) : t('facts.tripsRange', { few, many });
  };
  // (the head of a kind of day: its name, and beside it its two lines; a summary holds no blocks, so spans)
  // (the kind of day today is, marked so: the rider need not work out that Wednesday is "Mo–Fr")
  const head = (group, folds) => [
    // (each part of the days on one line: "Mo, Di–" never breaks before "Do")
    h('span', { class: 'when' }, dayParts(group.dates, context.weekday).map((part, k) => [k ? commaOf(context.lang) : null, h('span', { class: 'part' }, part)]), group.dates.includes(today) ? h('span', { class: 'today' }, t('facts.todayMark')) : null),
    h('span', { class: 'said' },
      h('span', { class: 'span' }, group.first === null ? t('facts.noTrips') : timeRange(time(group.first), time(group.last), context.lang)),
      group.first === null ? null : h('span', { class: 'often' }, often(group))),
    folds ? iconOf(mdiChevronUp) : null,
  ];
  const days = groups.map((group) => {
    // (a day of one or two departures has them in its head, first and last: nothing more to open)
    // (the hour it is, on the kind of day today is: its hours counted from the start of today's service day, where an answer
    // held from the day before has another first of its days, #375)
    const marked = group.dates.includes(today);
    const start = marked && today !== group.dates[0] ? context.dayStart(today) : group.start;
    const lines = group.departures?.length > 2 ? hourLines({ ...group, start }, now, marked) : [];
    if (!lines.length) return h('li', {}, h('div', { class: 'days-head' }, head(group, false)));
    const key = group.dates.join(',');
    // (one kind of day open at a time: opening another closes it, as the browser does for details of one name)
    return h('li', {}, h('details', { class: 'days', name: 'timetable-days', open: open.has(key), 'data-days': key },
      h('summary', { class: 'days-head', 'data-focus': `days ${key}` }, head(group, true)),
      // (the minutes for the eye, two digits each; read out, the times in full, or that none leaves)
      h('ul', { class: 'hour-lines' }, lines.map((line) => h('li', line.now ? { class: 'now', 'aria-current': 'time' } : {},
        h('span', { class: 'hh', 'aria-hidden': 'true' }, hourLabel(line.from, context)), ' ',
        h('span', { class: `mm${line.times.length ? '' : ' none'}`, 'aria-hidden': 'true' }, line.times.length ? line.minutes.map((minute) => String(minute).padStart(2, '0')).join(' ') : '–'),
        // (read out once: the times, which say their hour; or the hour and that none leaves, midnight as "0 Uhr" as shown)
        h('span', { class: 'spoken' }, line.times.length ? list(line.times.map(time)) : `${hourParts(line.from, context).join('')}: ${t('facts.none')}`))))));
  });
  const towns = facts.towns ?? [];
  const along = [
    [facts.minutes !== null && facts.minutes !== undefined ? t('facts.endToEnd', { count: facts.minutes }) : null, facts.stops ? t('facts.stops', { count: facts.stops }) : null].filter(Boolean).join(' · '),
    !towns.length ? null : towns.length <= 4 ? t('facts.through', { towns: list(towns) }) : t('facts.throughMany', { count: towns.length, from: towns[0], to: towns.at(-1) }),
  ].filter(Boolean);
  return [
    h('h2', { class: 'timetable-head' }, h('button', { type: 'button', class: 'to-timetable', 'data-focus': 'timetable-head' },
      h('span', { class: 'what' }, h('span', { class: 'title' }, t('facts.timetable')), stop ? h('span', { class: 'from' }, t('facts.timetableFrom', { stop })) : null),
      iconOf(mdiChevronUp))),
    h('section', { class: 'line-timetable', 'data-mode': mode },
      h('ul', { class: 'timetable-days' }, days),
      along.length ? h('div', { class: 'along' }, along.map((said) => h('p', {}, said))) : null),
  ];
}

// ---------- a line ----------

// A stop on the line of a trip or of a line is drawn as the map draws it
// (drawStop, drawHeartStop in app.js), at its small size: a white pill with a
// dot in the colour of each kind that calls there, the line's own always
// among them, also where nothing else is known of it (beyond the area); a
// white heart with them for a favourite. Where more than three kinds call
// (a pill of two rows; a heart that large), its row is as high as one with a
// line below its name, NOTED_ROW.
const TALL_KINDS = 3;

/** The kinds a stop of a list is drawn with: those that call there, in the order of the map's dots, its line's own among them. */
const kindsOf = (modes, own) => KINDS.filter((kind) => kind === kindOf(own) || (modes ?? []).includes(kind));

/** The mark of a stop of a list, its pill or its heart (stopMark, heartMark in stops.js), with its middle and its half height. */
function markOf(kinds, favourite) {
  if (!favourite) {
    const mark = stopMark(kinds.length, false);
    return { mark, heart: false, half: mark.h / 2 };
  }
  const mark = heartMark(kinds.length, false);
  const unit = mark.size / 24;
  // (the heart reaches further below its middle than above it: its box as high as the lower half twice, so that its middle is the box's)
  return { mark, heart: true, unit, half: (21.35 - HEART_MIDDLE[1]) * unit };
}

/** Whether the mark of a stop of a list needs a row as high as one with a line below its name. */
export const tallMark = (modes, own) => kindsOf(modes, own).length > TALL_KINDS;

/**
 * The mark of a stop on the line of a trip or a line: as the map draws it
 * (see TALL_MARK), its dots coloured by style.css by the kind each is of.
 * @param modes the kinds that call there, as the server has them
 * @param own the kind of the line, which is always among them
 */
export function stopSign(modes, own, favourite = false) {
  const kinds = kindsOf(modes, own);
  const { mark, heart, unit, half } = markOf(kinds, favourite);
  const dots = mark.dots.map(([cx, cy], i) => h('circle', { 'data-mode': kinds[i], cx: cx.toFixed(2), cy: cy.toFixed(2), r: mark.dot }));
  const outline = (name) => (heart
    ? h('path', { class: name, d: mdiHeart, transform: `translate(${(-HEART_MIDDLE[0] * unit).toFixed(2)} ${(-HEART_MIDDLE[1] * unit).toFixed(2)}) scale(${unit.toFixed(4)})` })
    : h('rect', { class: name, x: (-mark.w / 2).toFixed(2), y: (-mark.h / 2).toFixed(2), width: mark.w, height: mark.h, rx: mark.corner }));
  // (on a ground of its own: one that is passed is faded, and the line it is on is not to show through)
  return h('svg', { class: `stop-sign${heart ? ' loved' : ''}`, ...markBox(mark, half), 'aria-hidden': 'true' }, outline('ground'), h('g', {}, outline('edge'), dots));
}

// The box of the mark of a stop, and of its ring, which reaches out of it: the
// same for both, so that the browser puts both on the same pixels at any zoom.
function markBox(mark, half) {
  const w = mark.w / 2 + 1;
  const y = half + 1;
  return { viewBox: `${(-w).toFixed(2)} ${(-y).toFixed(2)} ${(2 * w).toFixed(2)} ${(2 * y).toFixed(2)}`, width: (2 * w).toFixed(2), height: (2 * y).toFixed(2) };
}

// The ring of a stop that is chosen, as the map draws that of an open stop:
// round a pill (drawRing in app.js) the pill's outline RING_GAP out, as wide
// as RING_WIDTH; round a heart (cutHeartRing) from RING_GAP to RING_GAP +
// RING_WIDTH outside it; in the colours of the stop's kinds, each on an equal
// share of the way round from the top (kindsRing), on edges of white
// RING_EDGE wide. Cut from bands round the outline of the mark: a mask of
// that outline grown by one width and less it grown by a smaller one.
const RING_GAP = 5;
const RING_WIDTH = 2.5;
const RING_EDGE = 1;

/**
 * The ring of a stop of a list that is chosen, the stop the details were
 * opened from: over its mark, under a vehicle going by and over one at that
 * stop (app.js, drawLineVehicles). Drawn in the box of the mark (markBox),
 * out of which it reaches.
 * @param key what its masks are named by, of its own in the page
 */
export function stopRing(modes, own, favourite, key) {
  const kinds = kindsOf(modes, own);
  const { mark, heart, unit, half } = markOf(kinds, favourite);
  // (from where to where outside the outline the colours lie, and the white)
  const [from, to] = heart ? [RING_GAP, RING_GAP + RING_WIDTH] : [RING_GAP - RING_WIDTH / 2, RING_GAP + RING_WIDTH / 2];
  const outline = (attrs) => (heart
    ? h('path', { d: mdiHeart, transform: `translate(${(-HEART_MIDDLE[0] * unit).toFixed(2)} ${(-HEART_MIDDLE[1] * unit).toFixed(2)}) scale(${unit.toFixed(4)})`, 'stroke-linejoin': 'round', ...attrs, 'stroke-width': attrs['stroke-width'] === undefined ? undefined : (attrs['stroke-width'] / unit).toFixed(3) })
    : h('rect', { x: (-mark.w / 2).toFixed(2), y: (-mark.h / 2).toFixed(2), width: mark.w, height: mark.h, rx: mark.corner, ...attrs }));
  const band = (id, inner, outer) => h('mask', { id },
    outline({ fill: 'none', stroke: '#fff', 'stroke-width': 2 * outer }),
    outline({ fill: '#000', stroke: '#000', 'stroke-width': 2 * inner }));
  const w = mark.w / 2 + to + RING_EDGE + 1;
  const y = half + to + RING_EDGE + 1;
  // (a wedge of the way round for each kind, from the top as the hands of a clock go)
  const wedge = (i) => {
    const points = ['0,0'];
    for (let k = 0; k <= 16; k++) {
      const angle = -Math.PI / 2 + (2 * Math.PI * (i + k / 16)) / kinds.length;
      points.push(`${(60 * Math.cos(angle)).toFixed(2)},${(60 * Math.sin(angle)).toFixed(2)}`);
    }
    return h('polygon', { class: 'share', 'data-mode': kinds[i], points: points.join(' ') });
  };
  return h('svg', { class: 'stop-ring', ...markBox(mark, half), 'aria-hidden': 'true' },
    h('defs', {}, band(`${key}-edge`, from - RING_EDGE, to + RING_EDGE), band(`${key}-colours`, from, to)),
    h('rect', { class: 'edges', x: (-w).toFixed(2), y: (-y).toFixed(2), width: (2 * w).toFixed(2), height: (2 * y).toFixed(2), mask: `url(#${key}-edge)` }),
    h('g', { mask: `url(#${key}-colours)` }, kinds.map((_, i) => wedge(i))));
}

/**
 * What a screen reader hears of a stop of a list besides its name: the kinds
 * its mark shows by colour, but for the line's own, and that it is a
 * favourite, as the search says it (#325).
 */
export function stopSaid(modes, own, favourite, { t, list, lang }) {
  const others = kindsOf(modes, own).filter((kind) => kind !== kindOf(own)).map((kind) => t(`mode.${kind}`));
  return [others.length ? list(others) : null, favourite ? t('search.favourite') : null].filter(Boolean).map((part) => `${commaOf(lang)}${part}`).join('');
}

// (how far up from halfway a vehicle between two stops is drawn: its disc reaches 11 px up, its arrowhead 17 px down)
const HALFWAY_UP = 3;

/**
 * Where a vehicle is drawn on the line of a list (a trip, a line), by its
 * track [time, x, y, …] (trackAt): never half over the mark of a stop. On a
 * stop while it stands there, and for the first and last quarter of its way
 * from one to the next; else halfway between them, HALFWAY_UP px up, so that
 * its disc above and its arrowhead below reach as far into the two marks.
 * standing: it waits at a stop, and has no arrowhead.
 */
export function vehicleSpot(track, now) {
  if (now <= track[0]) return { x: track[1], y: track[2], standing: true };
  for (let k = 3; k < track.length; k += 3) {
    if (now >= track[k]) continue;
    const [x0, y0, x1, y1] = [track[k - 2], track[k - 1], track[k + 1], track[k + 2]];
    if (x0 === x1 && y0 === y1) return { x: x0, y: y0, standing: true };
    const share = (now - track[k - 3]) / (track[k] - track[k - 3]);
    if (share < 0.25) return { x: x0, y: y0, standing: false };
    if (share > 0.75) return { x: x1, y: y1, standing: false };
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 - HALFWAY_UP, standing: false };
  }
  return { x: track[track.length - 2], y: track[track.length - 1], standing: true };
}

/**
 * Where a vehicle is on the map by its stops, as its list puts it
 * (vehicleSpot): on a stop while it is there and for the first and last
 * quarter of the way to the next, else halfway. Null once it has left the
 * last of them.
 * @param track [[when it arrives, when it leaves, lat, lon], …]
 * @param begins whether it begins at the first of them, and waits there
 *   before it leaves; where it comes from elsewhere it is nowhere until then
 */
export function placeByStops(track, time, begins) {
  for (let k = 0; k < track.length; k++) {
    const [arrives, leaves, lat, lon] = track[k];
    if (time <= leaves && ((k === 0 && begins) || time >= arrives)) return { lat, lon };
    if (time < arrives) return null;
    if (k + 1 === track.length || time >= track[k + 1][0]) continue;
    const next = track[k + 1];
    const share = (time - leaves) / (next[0] - leaves);
    if (share < 0.25) return { lat, lon };
    if (share > 0.75) return { lat: next[2], lon: next[3] };
    return { lat: (lat + next[2]) / 2, lon: (lon + next[3]) / 2 };
  }
  return null;
}

// The rows of the stops of a line (#256), in px, as style.css has them: a
// station, and one with a line below its name, as high as every row is on a
// touch screen (context.touch: "room for a finger"); and the padding above them.
export const STOP_ROW = 32;
export const NOTED_ROW = 44;
const STOPS_TOP = 6;
// Where its line runs, from the side the list begins at (the right where it is
// read right to left), and that of a branch.
// (that of a trip at the same place, style.css; a branch far enough out for the pills of both)
const LINE_X = 30;
const BRANCH_X = LINE_X + 28;
// A vehicle as the map draws it from zoom 14 (app.js): its radius, and its
// arrowhead from the edge of the disc at ±0.6 rad to 6 px beyond, pointing
// down the list, the way it goes.
export const VEHICLE_R = 11;
// How wide what the vehicles are drawn in is: the line of the list, a branch beside it and the flags (style.css).
export const LINE_CANVAS_PX = 100;
const point = (a, r) => `${(Math.cos(a) * r).toFixed(2)},${(Math.sin(a) * r).toFixed(2)}`;
const ARROW_DOWN = `M${point(Math.PI / 2, VEHICLE_R + 6)}L${point(Math.PI / 2 + 0.6, VEHICLE_R)}L${point(Math.PI / 2 - 0.6, VEHICLE_R)}Z`;

/** What a vehicle carries on its disc, on the map and in the stops of its line: the first word of its line, four letters at most. */
export function vehicleLabel(line) {
  const first = line.trim().split(/\s+/)[0] || '?';
  return first.length > 4 ? first.slice(0, 4) : first;
}

// The colour of a delay as a flag on a marker, by its class. Late, it is one
// class "hotter" than the dots, for the same reason (see .delay in style.css).
export const FLAG_COLOR = { early: 'early', ok: 'ok', minor: 'major', major: 'severe', severe: 'severe' };

/**
 * The flag a vehicle carries at its shoulder: its delay in minutes, early or
 * late, or a question mark where none is reported while others have one
 * (`live`). On time to the minute it carries none.
 * @returns { text, color } with the class of its colour (FLAG_COLOR, or none for the question mark), or null
 */
export function delayFlag(delay, live) {
  if (delay === null || delay === undefined) return live ? { text: '?', color: 'none' } : null;
  if (Math.round(delay / 60) === 0) return null;
  return { text: delayText(delay), color: FLAG_COLOR[delayClass(delay)] };
}

/**
 * The head of the details of a line: its name and kind, who runs it and how
 * many of its vehicles are under way, or that none is, as the map then shows
 * nothing but the line; and where it goes two ways, the switch between them
 * (#256), each named by the destination it shows over most of its way.
 * @param way the way shown, or null for no switch
 */
export function lineHead(line, context, way = null) {
  const { t } = context;
  // (not where the page does not know it: without a connection, see app.js "a connection lost")
  const { length: count } = line.vehicles;
  const underWay = line.counted === false ? '' : count ? t('line.vehicles', { count }) : t('line.noVehicle');
  const sub = [line.agency, underWay].filter(Boolean).join(' · ');
  const ways = line.ways ?? [];
  // (the way to its timetable for the keyboard, before the stops: a button that cannot be seen, whose ring is drawn on the
  // heading of the timetable, which waits at the foot of the details, and which does what that heading does; see app.js)
  const timetable = line.facts?.ways?.[way ?? 0];
  const toTimetable = timetable?.week?.length
    ? h('button', { type: 'button', class: 'timetable-key spoken', 'data-focus': 'timetable', 'aria-label': [t('facts.timetable'), timetable.stop ? t('facts.timetableFrom', { stop: timetable.stop }) : null].filter(Boolean).join(' ') })
    : null;
  return panelHead([badge(line.name, line.mode), h('span', {}, t(`mode.${kindOf(line.mode)}`)), line.listed ? kindInfo(line.listed, context) : null], h('p', { class: 'sub' }, sub),
    // (how often it runs now the way its stops show and its last trip today, #289)
    line.facts?.ways?.length && dayHolds(line.facts.date, line.facts.last, context) ? h('p', { class: 'facts' }, todayText(line.facts.ways[Math.min(way ?? 0, line.facts.ways.length - 1)].today, context, line.facts.ways[Math.min(way ?? 0, line.facts.ways.length - 1)].stop)) : null,
    way !== null && ways.length > 1
      ? h('p', { class: 'sub with-choice line-ways' }, h('span', {}, t('line.toward')),
        h('span', { class: 'view-switch ways', role: 'group', 'aria-label': t('line.ways') },
          ways.map((one, i) => h('button', { type: 'button', 'aria-pressed': String(i === way), 'data-way': i, title: t('line.to', { destination: one.to }) }, h('span', {}, one.to)))))
      : null,
    toTimetable);
}

/**
 * The stops of a line in one direction (#256), as a trip lists its stops: a
 * line with a ring for each station, each a link to its page, the town
 * below a name that does not say it (#246) and that some trips start or end
 * there; branches where they leave the line or join it, the line going on
 * beside them. Its vehicles under way on that line where they are, as the
 * map draws them, with their flags; each opens its trip.
 * @param line as api/line answers, with `ways` (Timetable.lineStops)
 * @param context { t, live, colorBy, flags, moving }: whether delays are
 *   coming in (for the question mark of a flag), the map's settings for the
 *   colour of a vehicle and its flag, and whether the page moves the
 *   vehicles: then it draws them itself on a canvas, under a button for each
 *   that cannot be seen (app.js); else they are drawn in their places, as
 *   the page sent has them
 */
export function lineStops(line, context, way = 0) {
  const { t } = context;
  const one = line.ways?.[way];
  if (!one) return [];
  const towns = townsAlong([...one.stops, ...one.branches.flatMap((branch) => branch.stops)]);
  const noteOf = (stop) => (stop.start && stop.end ? t('line.turns') : stop.start ? t('line.starts') : stop.end ? t('line.ends') : null);
  // (the rows one after the other, and the middle of each, where the vehicles between them are placed)
  let y = STOPS_TOP;
  const row = (stop, town, note, className) => {
    const below = isolatedEach([town, note].filter(Boolean), context.lang).join(' · ');
    const favourite = context.favourite?.(stop) ?? false;
    const tall = !below && tallMark(stop.modes, line.mode);
    // (the stop the line was opened from, chosen: its ring, which a screen reader hears of)
    const chosen = context.chosen?.(stop) ?? false;
    const said = `${stopSaid(stop.modes, line.mode, favourite, context)}${chosen ? `${commaOf(context.lang)}${t('stop.chosen')}` : ''}`;
    const height = below || tall || context.touch ? NOTED_ROW : STOP_ROW;
    const middle = y + height / 2;
    y += height;
    const name = below ? h('span', { class: 'name' }, h('span', { class: 'stop' }, stop.name), h('span', { class: 'town' }, below)) : h('span', { class: 'name' }, stop.name);
    return { middle, chosen, node: h('li', { class: className }, h('a', { class: `row on-line${below ? ' in-town' : ''}${tall ? ' tall' : ''}`, href: stop.path, 'data-station': stop.id, title: stop.name },
      h('span', { class: 'rail' }, stopSign(stop.modes, line.mode, favourite), chosen ? stopRing(stop.modes, line.mode, favourite, `ring-${stop.id}`) : null), name, said ? h('span', { class: 'spoken' }, said) : null)) };
  };
  const ends = (i, n) => `on-line station${i === 0 ? ' first' : ''}${i === n - 1 ? ' last' : ''}`;
  const middles = [];
  const inBranches = one.branches.map(() => []);
  // (where the chosen stop is, for the page to tell a vehicle there: app.js lays its ring over that one alone)
  let chosenAt = null;
  let next = one.stops.length; // (the town of the next stop of a branch, after those of the list)
  const branch = (k) => {
    const { after, before, stops } = one.branches[k];
    // (one that leaves the line, one that joins it, one that does both, as a loop off a station and back, or one apart)
    const kind = [after !== null ? 'leaves' : null, before !== null ? 'joins' : null].filter(Boolean).join(' ') || 'apart';
    return h('li', { class: `branch-part ${kind}` }, h('ul', { class: 'branch' }, stops.map((stop, i) => {
      const { middle, chosen, node } = row(stop, towns[next++], null, ends(i, stops.length));
      inBranches[k].push(middle);
      if (chosen) chosenAt = [BRANCH_X, middle];
      return node;
    })));
  };
  // (a branch that leaves the line after its station, one that joins it before its station, one apart at the end)
  const items = [];
  one.stops.forEach((stop, i) => {
    one.branches.forEach((b, k) => b.after === null && b.before === i && items.push(branch(k)));
    const { middle, chosen, node } = row(stop, towns[i], noteOf(stop), ends(i, one.stops.length));
    middles.push(middle);
    if (chosen) chosenAt = [LINE_X, middle];
    items.push(node);
    one.branches.forEach((b, k) => b.after === i && items.push(branch(k)));
  });
  one.branches.forEach((b, k) => b.after === null && b.before === null && items.push(branch(k)));
  // the vehicles, between the middles of the rows of their two stations, as far as they have come
  const at = (v, i) => {
    if (v.branch === null) return [LINE_X, middles[i]];
    const { after, before } = one.branches[v.branch];
    const mids = inBranches[v.branch];
    return i < 0 ? [LINE_X, middles[after]] : i >= mids.length ? [LINE_X, middles[before]] : [BRANCH_X, mids[i]];
  };
  // (the stop each comes to next, for its name, vehicleName: none at the end of its way, where it has come to its last stop)
  const stopAt = (v, i) => {
    if (v.branch === null) return one.stops[i];
    const { after, before, stops } = one.branches[v.branch];
    return i < 0 ? one.stops[after] : i >= stops.length ? one.stops[before] : stops[i];
  };
  const named = (v) => ({ ...v, next: v.next ?? (v.from === v.until ? null : stopAt(v, v.until)?.name ?? null) });
  // (and where they will be when, from their tracks, for the page to move them by itself: app.js)
  const vehicles = one.vehicles.map(named).map((v) => {
    const track = (v.track ?? []).flatMap((value, k) => (k % 2 === 0 ? [value] : at(v, value).map((px) => Math.round(px * 10) / 10)));
    const [x0, y0] = at(v, v.from);
    const [x1, y1] = at(v, v.until);
    // (without a track, from the stop it left to the next one, which it has come this share of the way)
    const spot = vehicleSpot(track.length ? track : [0, x0, y0, 1, x1, y1], track.length ? context.now : v.come);
    return (context.moving ? movingVehicle : lineVehicle)(line, v, spot, context, track);
  });
  const list = h('ul', { class: 'line-stops', 'data-mode': kindOf(line.mode) }, items);
  if (!vehicles.length) return [h('div', { class: 'line-body' }, list)];
  return [h('div', { class: 'line-body' }, list, context.moving
    ? h('div', { class: 'line-vehicles', 'data-chosen': chosenAt ? chosenAt.map((px) => Math.round(px * 10) / 10).join(',') : null }, h('canvas', { class: 'line-canvas', 'aria-hidden': 'true' }), vehicles)
    : h('svg', { class: 'line-vehicles', height: Math.round(y + STOPS_TOP) }, vehicles))];
}

/**
 * Where a vehicle on the stops of a line is at a moment, by its track:
 * [time, x, y, …], from one place to the next as the time goes, before the
 * first at the first and after the last at the last.
 */
export function trackAt(track, now) {
  if (now <= track[0]) return [track[1], track[2]];
  for (let k = 3; k < track.length; k += 3) {
    if (now >= track[k]) continue;
    const f = (now - track[k - 3]) / (track[k] - track[k - 3]);
    return [track[k - 2] + (track[k + 1] - track[k - 2]) * f, track[k - 1] + (track[k + 2] - track[k - 1]) * f];
  }
  return [track[track.length - 2], track[track.length - 1]];
}

/**
 * The sign of a vehicle on the stops of a line, as the map draws it, around
 * the middle of its disc: its parts, what it is called, and what its
 * colour goes by.
 */
function vehicleSign(line, v, context, arrow = true) {
  const { live = false, colorBy = 'mode', flags = true } = context;
  const label = vehicleLabel(line.name);
  const font = label.length > 3 ? 8 : label.length > 2 ? 9.5 : 11;
  // (no flag where the colour says the delay, nor where the visitor switched them off, as on the map)
  const flag = colorBy === 'mode' && flags ? delayFlag(v.delay, live) : null;
  const width = flag ? (flag.text === '?' ? 12 : flag.text.length * 5.4 + 6) : 0;
  // (at the shoulder towards the names: on the left of a rail on the right)
  const mirrored = textDirection(context.lang) === 'rtl';
  const reach = Math.max(19, VEHICLE_R * 0.55 + width + 3);
  const attrs = {
    'data-trip': v.id,
    'aria-label': vehicleName(line, v, context),
    'data-mode': kindOf(line.mode),
    'data-delay': colorBy === 'delay' ? delayClass(v.delay) : null,
  };
  const parts = [
    arrow ? h('path', { d: ARROW_DOWN }) : null,
    h('circle', { r: VEHICLE_R }),
    h('text', { y: (font * 0.36).toFixed(1), 'font-size': font }, label),
    flag ? h('g', { class: `flag ${flag.color}`, transform: `translate(${mirrored ? (-VEHICLE_R * 0.55 - width).toFixed(2) : VEHICLE_R * 0.55} ${-VEHICLE_R - 5})` },
      h('rect', { width: width.toFixed(1), height: 12, rx: 4 }),
      h('text', { x: (width / 2).toFixed(1), y: 9 }, flag.text)) : null,
    // (the ring of the keyboard focus, last, round all of it: its arrowhead and its flag inside)
    h('rect', { class: 'ring', x: mirrored ? (-reach).toFixed(1) : -19, y: -21, width: (19 + reach).toFixed(1), height: 42, rx: 10 }),
  ];
  return { attrs, parts };
}

/**
 * What a vehicle on the stops of a line is called for a screen reader: as its
 * trip ("Tram 10 nach Am Wegfeld"), with the stop it comes to next and its
 * delay, so that several of a line are told apart. The same for one under
 * the crosshair of the map (app.js), which may come without where it goes.
 * Without the delay where it is the last one known, long without an answer
 * (`stale`, see "a connection lost" in app.js): the note says so then.
 */
export function vehicleName(line, v, context) {
  const { t, stale = false, lang } = context;
  const named = firstUp(lineSaid(line.name, line.mode, context), lang);
  return [v.to ? `${named} ${t('line.to', { destination: v.to })}` : named, v.next ? `${t('trip.next')} ${v.next}` : null, stale ? null : delayText(v.delay)].filter(Boolean).join(commaOf(lang));
}

/** A vehicle on the line of the stops (lineStops) in its place, as the page sent has it: a button drawn there, with its track in px. */
function lineVehicle(line, v, { x, y, standing }, context, track = []) {
  const { attrs, parts } = vehicleSign(line, v, context, !standing);
  // (right to left its box of LINE_CANVAS_PX stands at the right edge of the list, style.css)
  const across = textDirection(context.lang) === 'rtl' ? LINE_CANVAS_PX - x : x;
  return h('g', { class: 'line-vehicle', transform: `translate(${across.toFixed(1)} ${y.toFixed(1)})`, 'data-trip': v.id, role: 'button', tabindex: '0', ...attrs, 'data-track': track.length ? track.join(',') : null },
    h('rect', { class: 'hit', x: -18, y: -18, width: 36, height: 36, rx: 18 }), parts);
}

/**
 * A vehicle on the line of the stops (lineStops) that the page moves and
 * draws itself, as the map does (app.js): a button that cannot be seen, for a
 * tap, the keyboard and a screen reader, with what the page draws it by:
 * where it is (data-at), its track in px, its kind, delay and label.
 */
function movingVehicle(line, v, { x, y }, context, track = []) {
  return h('button', { type: 'button', class: 'line-vehicle', 'data-trip': v.id, 'aria-label': vehicleName(line, v, context),
    'data-mode': kindOf(line.mode), 'data-late': v.delay ?? null, 'data-label': vehicleLabel(line.name),
    'data-at': `${x.toFixed(1)},${y.toFixed(1)}`, 'data-track': track.length ? track.join(',') : null });
}
