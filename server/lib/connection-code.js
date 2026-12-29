// The code in the address of a connection (#477): c/<code>. It has all of it
// in a few letters and digits – its two ends, its day, and for each ride when
// it leaves, its line and the stops where one gets on and off –, so that a
// link to it is short and the server need not keep any. A stop is in it by a
// number made of its address, a line by one made of its name, both of which
// a later timetable has as well: Addresses (addresses.js) finds by them the
// stops and the trips. This module only writes and reads the code.
//
//   ends      7 letters each, by which a stop is told from all others
//   day       3 letters: days since 2020, of the first ride
//   a ride    5 letters: the minute of its day, how many days after the ride
//             before it (dayBefore), its line, whether it is the last, and
//             which of its two stops follow, of 4 letters each: with the
//             minute and the line that is enough to tell the ride. Where one
//             gets on is left out where one got off before, or where the
//             connection starts; where one gets off where that is its end.

import { MAX_RIDES } from './journeys.js';

// (digits, and letters without the vowels, which would make words of them, and without the l, which looks like a 1; all of
// them small, as an address is read in small letters)
const LETTERS = '0123456789bcdfghjkmnpqrstvwxyz';
const END = 7;
const STOP = 4;
const DAY = 3;
const RIDE = 5;
// (the day the clocks go back has 25 hours)
const MINUTES = 25 * 60;
// (a search looks at the trips of four days, some of which run past midnight)
const DAYS = 5;
// (a ride may be planned to leave before the one it is caught from, as it is late: by less than this many minutes)
const EARLY = 6 * 60;
// What is said of the stop where one gets off: that it follows, and another ride after it; that it follows, of the last
// ride, as one walks on from there; or that it is the end. A code cut off where a ride ends says by it that more is missing.
const [CHANGE, WALK, END_OF_ALL] = [0, 1, 2];
// (as many as fit into the letters of a ride beside all that)
const LINES = Math.floor(LETTERS.length ** RIDE / (MINUTES * DAYS * 2 * 3));
const DAY_MS = 86_400_000;
const FIRST_DAY = Date.UTC(2020, 0, 1);

/** A number from 0 on, made of a text, which stays what it is in every version: two rounds of 32-bit multiplications (cyrb53). */
function numberOf(text) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const letter = text.charCodeAt(i);
    a = Math.imul(a ^ letter, 2654435761);
    b = Math.imul(b ^ letter, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 2 ** 32 * (b & 0x1fffff) + (a >>> 0);
}

/** The number of a stop, by its address (stopPath in public/address.js), as an end of a connection has it. */
export const codeOf = (address) => numberOf(address) % LETTERS.length ** END;
/** And the shorter one, as where one gets on or off, of that. */
export const shortOf = (code) => code % LETTERS.length ** STOP;
/** The number of a line, by its name as an address has it (slug). */
export const lineCode = (name) => numberOf(name) % LINES;

/** A number in so many letters. */
function written(number, letters) {
  let text = '';
  for (let rest = number; text.length < letters; rest = Math.floor(rest / LETTERS.length)) text = LETTERS[rest % LETTERS.length] + text;
  return text;
}
const read = (text) => [...text].reduce((number, letter) => number * LETTERS.length + LETTERS.indexOf(letter), 0);

/** A day (yyyymmdd) as the number of days since the first, and back. */
const numberOfDay = (day) => (Date.UTC(day.slice(0, 4), day.slice(4, 6) - 1, day.slice(6)) - FIRST_DAY) / DAY_MS;
const dayOfNumber = (number) => new Date(FIRST_DAY + number * DAY_MS).toISOString().slice(0, 10).replaceAll('-', '');
/** The first day the ride after one can leave on, which leaves in that minute of its day. */
const dayBefore = (number, minute) => (minute < EARLY ? number - 1 : number);

/**
 * The code of a connection.
 * @param from, to its two ends (codeOf)
 * @param rides [{ day, minute, line, on, off }]: the day it leaves on
 *   (yyyymmdd) and the minute of that, counted from midnight on, its line
 *   (lineCode), and where one gets on and off (shortOf), null where that is
 *   left out: off for the last alone
 */
export function writeCode({ from, to, rides }) {
  const legs = rides.map(({ day, minute, line, on, off }, k) => {
    const later = k ? numberOfDay(day) - dayBefore(numberOfDay(rides[k - 1].day), rides[k - 1].minute) : 0;
    const end = off === null ? END_OF_ALL : k === rides.length - 1 ? WALK : CHANGE;
    const stops = [on, off].map((stop) => (stop === null ? '' : written(stop, STOP)));
    return written((((minute * DAYS + later) * 2 + (on === null ? 0 : 1)) * 3 + end) * LINES + line, RIDE) + stops.join('');
  });
  return [written(from, END), written(to, END), written(numberOfDay(rides[0].day), DAY), ...legs].join('');
}

/** What a code says, as writeCode() takes it, or null for what is none. */
export function readCode(code) {
  let at = 0;
  const next = (letters) => read(code.slice(at, (at += letters)));
  if ([...code].some((letter) => !LETTERS.includes(letter))) return null;
  const [from, to] = [next(END), next(END)];
  let day = next(DAY);
  const rides = [];
  for (let end = CHANGE; end === CHANGE;) {
    // (cut off, or longer than a search gives)
    if (at >= code.length || rides.length === MAX_RIDES) return null;
    const ride = next(RIDE);
    let rest = Math.floor(ride / LINES);
    const take = (among) => {
      const said = rest % among;
      rest = Math.floor(rest / among);
      return said;
    };
    end = take(3);
    const follows = take(2);
    const later = take(DAYS);
    const minute = rest;
    if (minute >= MINUTES || (!rides.length && later)) return null;
    day += later;
    rides.push({ day: dayOfNumber(day), minute, line: ride % LINES, on: follows ? next(STOP) : null, off: end === END_OF_ALL ? null : next(STOP) });
    day = dayBefore(day, minute);
  }
  return at === code.length ? { from, to, rides } : null;
}
