// When a list of connections is to leave (#470): now, or from a day and a
// time on that a rider has chosen. Such a time is a moment, in epoch seconds;
// in the address of the list it is what the clocks of the area say then,
// without a zone, as a rider would write it down:
//   leave=2026-12-29T18:00
// Without the page around it, so that it can be tested as it is
// (test/leave.test.js).

import { dayOf, epochOf, localOf } from './i18n.js';

// How many days after today can be chosen: further ahead a timetable changes too much to plan by it.
const DAYS_AHEAD = 28;

const minuteOf = (epoch) => Math.floor(epoch / 60);

/** The day after a date, or so many after it, both YYYY-MM-DD: by the calendar, whatever the clocks do. */
const dayAfter = (day, count = 1) => new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10);

/** The time an address asks for (leave=), as it is written there; null where it asks for none, or for what is no date and time of day. */
export function readLeave(search) {
  const asked = new URLSearchParams(search).get('leave') ?? '';
  if (!/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(asked)) return null;
  const read = new Date(`${asked}:00Z`);
  // (30 February would be read as 2 March, and a month 13 as nothing)
  return Number.isNaN(read.getTime()) || read.toISOString().slice(0, 16) !== asked ? null : asked;
}

/** Whether a chosen time is over: with the minute after it, as the clock beside it shows. Never for now (null). */
export const isOver = (leave, now) => leave !== null && minuteOf(leave) < minuteOf(now);

/** What a rider who wants to leave later begins with: the next full half hour. */
export function firstLeave(now) {
  const minutes = Number(localOf(now).slice(-2));
  return (minuteOf(now) + 30 - (minutes % 30)) * 60;
}

/**
 * The moment of a day (YYYY-MM-DD) and a time of day (HH:MM) as chosen: one
 * that is over today is meant for tomorrow. A day that has passed meanwhile,
 * as in a window open over midnight, is today.
 */
export function leaveAt(day, time, now) {
  const today = dayOf(now);
  if (day > today) return epochOf(`${day}T${time}`);
  const leave = epochOf(`${today}T${time}`, now);
  return isOver(leave, now) ? epochOf(`${dayAfter(today)}T${time}`) : leave;
}

/**
 * The moment of another day chosen for a time of day: of today, where that
 * time is over, what a rider begins with (firstLeave), as today is what they
 * have just asked for.
 */
export function leaveOn(day, time, now) {
  const leave = epochOf(`${day}T${time}`, now);
  return isOver(leave, now) ? firstLeave(now) : leave;
}

/**
 * The days to choose from, YYYY-MM-DD: today, and those after it as far as
 * the timetable goes, DAYS_AHEAD at the most.
 * @param until the last day of the timetable, yyyymmdd as api/status has it; null where that is not known
 */
export function leaveDays(now, until) {
  const today = dayOf(now);
  return Array.from({ length: DAYS_AHEAD + 1 }, (_, k) => dayAfter(today, k)).filter((day, k) => k === 0 || !until || day.replaceAll('-', '') <= until);
}
