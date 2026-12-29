// What a list of connections is for (#470): from now on, or as a rider has
// chosen it, which the page keeps as one of
//   { kind: 'leave', at }    those that leave from that moment on, in epoch seconds
//   { kind: 'arrive', at }   the last ones that are there by then
//   { kind: 'last', night }  the last ones of a night, by the date it begins on, YYYY-MM-DD
// and null for now. In the address of the list a moment is what the clocks of
// the area say then, without a zone, as a rider would write it down:
//   leave=2026-12-29T18:00   arrive=2026-12-29T09:00   last=2026-12-31
// Without the page around it, so that it can be tested as it is
// (test/leave.test.js).

import { dayAfter, dayOf, epochOf, localOf, nightOf } from './i18n.js';

// How many days after today can be chosen at the most: the server answers up to a year ahead (SINCE_MAX_S in server/index.js).
const DAYS_AHEAD = 365;
// And where nothing says how far the timetable goes: as far as most do.
const DAYS_UNKNOWN = 28;
/** How many weeks the calendar has room for; one of more scrolls, and has its months to go to (leaveMonths). */
export const WEEKS_SHOWN = 6;

const minuteOf = (epoch) => Math.floor(epoch / 60);

/** The kinds of time to choose, by their names in an address; one that has several of them is for the first of these. */
export const WHEN = ['leave', 'arrive', 'last'];

/** Whether this is a date and a time of day, or for the last ones of a night a date. */
function isTime(kind, asked) {
  if (!(kind === 'last' ? /^\d{4}-\d\d-\d\d$/ : /^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/).test(asked)) return false;
  const read = new Date(kind === 'last' ? `${asked}T00:00Z` : `${asked}:00Z`);
  // (30 February would be read as 2 March, and a month 13 as nothing)
  return !Number.isNaN(read.getTime()) && read.toISOString().startsWith(asked);
}

/** What an address asks for, as it is written there: "leave=2026-12-29T18:00"; null where it asks for none of these, or for what is no such time. */
export function readWhen(search) {
  const address = new URLSearchParams(search);
  const kind = WHEN.find((one) => isTime(one, address.get(one) ?? ''));
  return kind ? `${kind}=${address.get(kind)}` : null;
}

/** What that is for the page, null for now. */
export function whenOf(written, now) {
  if (!written) return null;
  const [kind, asked] = written.split('=');
  return kind === 'last' ? { kind, night: asked } : { kind, at: epochOf(asked, now) };
}

/** And back: as an address has it, null for now. */
export const whenWritten = (when) => (when ? `${when.kind}=${when.kind === 'last' ? when.night : localOf(when.at)}` : null);

const hasPassed = (at, now) => minuteOf(at) < minuteOf(now);

/** Whether what is chosen is over: a time with the minute after it, as the clock beside it shows, a night in the morning (nightOf). Never for now (null). */
export const isOver = (when, now) => when !== null && (when.kind === 'last' ? when.night < nightOf(now) : hasPassed(when.at, now));

/** What a rider who wants to leave later begins with: the next full half hour. */
export function firstLeave(now) {
  const minutes = Number(localOf(now).slice(-2));
  return (minuteOf(now) + 30 - (minutes % 30)) * 60;
}

/** What one who wants to be there by a time begins with: an hour after that. */
export const firstArrive = (now) => firstLeave(now) + 3600;

/**
 * The moment of a day (YYYY-MM-DD) and a time of day (HH:MM) as chosen: one
 * that is over today is meant for tomorrow. A day that has passed meanwhile,
 * as in a window open over midnight, is today.
 */
export function leaveAt(day, time, now) {
  const today = dayOf(now);
  if (day > today) return epochOf(`${day}T${time}`);
  const leave = epochOf(`${today}T${time}`, now);
  return hasPassed(leave, now) ? epochOf(`${dayAfter(today)}T${time}`) : leave;
}

/**
 * The moment of another day chosen for a time of day: of today, where that
 * time is over, what a rider begins with (`first`: firstLeave or
 * firstArrive), as today is what they have just asked for.
 */
export function leaveOn(day, time, now, first = firstLeave) {
  const leave = epochOf(`${day}T${time}`, now);
  return hasPassed(leave, now) ? first(now) : leave;
}

/** The day a time of day of a night is on: until the morning it is the one after that it begins on (nightOf). */
export const dayInNight = (night, time) => (nightOf(epochOf(`${night}T${time}`)) === night ? night : dayAfter(night));

/**
 * The days to choose from, YYYY-MM-DD: today, and those after it as far as
 * the timetable goes.
 * @param until the last day of the timetable, yyyymmdd as api/status has it; null where that is not known
 * @param today the first of them: for nights the one it is on (nightOf)
 */
export function leaveDays(now, until, today = dayOf(now)) {
  return Array.from({ length: (until ? DAYS_AHEAD : DAYS_UNKNOWN) + 1 }, (_, k) => dayAfter(today, k)).filter((day, k) => k === 0 || !until || day.replaceAll('-', '') <= until);
}

/** How many days a day is after the first of its week, by the day weeks begin with: 1 (Monday) to 7 (Sunday). */
const intoWeek = (day, first) => (new Date(`${day}T00:00:00Z`).getUTCDay() - first + 7) % 7;

/**
 * The calendar of these days: whole weeks, one after the other across the
 * months, from that of the first to that of the last, seven days each. The
 * days around them, which fill the first and the last week, are `off`. One of
 * more than WEEKS_SHOWN goes on for so many from where its last month begins,
 * so that this can be scrolled to its top as well.
 * @param first the day weeks begin with, 1 (Monday) to 7 (Sunday)
 */
export function leaveWeeks(days, first) {
  const begin = dayAfter(days[0], -intoWeek(days[0], first));
  const weeks = (count) => Array.from({ length: count }, (_, week) => Array.from({ length: 7 }, (__, k) => dayAfter(begin, week * 7 + k)).map((day) => ({ day, off: day < days[0] || day > days.at(-1) })));
  const needed = weeks(Math.ceil((days.length + intoWeek(days[0], first)) / 7));
  return needed.length > WEEKS_SHOWN ? weeks(Math.max(needed.length, leaveMonths(needed).at(-1).week + WEEKS_SHOWN)) : needed;
}

/**
 * The months of a calendar that has more weeks than are in sight, each with
 * the week to go to for it (its index): the first whose last day is of that
 * month, which is the one with its first day. None where all are in sight.
 * @returns [{ month: YYYY-MM, week }]
 */
export function leaveMonths(weeks) {
  const months = [];
  if (weeks.length <= WEEKS_SHOWN) return months;
  weeks.forEach((days, week) => {
    const month = days.findLast(({ off }) => !off)?.day.slice(0, 7);
    if (month && month !== months.at(-1)?.month) months.push({ month, week });
  });
  return months;
}

/** How many days an arrow goes on in the calendar, by a day or a week, and Page Up and Down, by four weeks; back is less than none, undefined any other key. */
const daysOn = (key, rtl) => ({ ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: 7, ArrowUp: -7, PageDown: 28, PageUp: -28 })[key];

/**
 * The day a key goes to from one in the calendar: the arrows by a day and by
 * a week, Page Up and Down by four weeks, Home and End to the ends of the
 * week. Where there is no such day, an arrow stays, and the others go as far
 * as there are days.
 * @param days those to choose from (leaveDays)
 * @param rtl whether the calendar runs from right to left
 * @returns null for any other key
 */
export function dayTowards(day, key, days, first, rtl) {
  const by = daysOn(key, rtl) ?? { Home: -intoWeek(day, first), End: 6 - intoWeek(day, first) }[key];
  if (by === undefined) return null;
  const to = dayAfter(day, by);
  if (days.includes(to)) return to;
  if (key.startsWith('Arrow')) return day;
  return to < days[0] ? days[0] : days.at(-1);
}

/** The day an arrow, or Page Up or Down, would go to from one in the calendar, where that is none of these days: before the first of them, or after the last. Null where there is one, and for any other key. */
export function dayMissing(day, key, days, rtl) {
  const by = daysOn(key, rtl);
  const to = by && dayAfter(day, by);
  return !to || days.includes(to) ? null : to;
}

/** How many months stand side by side where all of them are shown (style.css has as many). */
const MONTHS_IN_ROW = 3;

/**
 * The month a key goes to from one of all of them (its index): the arrows to
 * the ones around it, Home and End to the first and the last. Where there is
 * none it stays.
 * @returns null for any other key
 */
export function monthTowards(which, key, count, rtl) {
  const to = { ArrowRight: which + (rtl ? -1 : 1), ArrowLeft: which + (rtl ? 1 : -1), ArrowDown: which + MONTHS_IN_ROW, ArrowUp: which - MONTHS_IN_ROW, Home: 0, End: count - 1 }[key];
  if (to === undefined) return null;
  return to >= 0 && to < count ? to : which;
}
