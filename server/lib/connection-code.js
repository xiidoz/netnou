// The code in the address of a connection (#477): c/<code>. It has all of it
// in a few letters and digits – its two ends, its day, and for each ride when
// it leaves, its line and the stops where one gets on and off –, so that a
// link to it is short and the server need not keep any. A stop is in it by a
// number made of its address, a line by one made of its name, both of which
// a later timetable has as well: Addresses (addresses.js) finds by them the
// stops and the trips. This module only writes and reads the code.
//
//   ends      7 letters each, by which a stop is told from all others
//   day       3 letters: days since 2020
//   a ride    5 letters: the minute of the day, its line, and which of its
//             two stops follow, of 4 letters each: with the minute and the
//             line that is enough to tell the ride. Where one gets on is left
//             out where one got off before, or where the connection starts;
//             where one gets off where that is its end.

import { MAX_RIDES } from './journeys.js';

// (digits, and letters without the vowels, which would make words of them, and without the l, which looks like a 1; all of
// them small, as an address is read in small letters)
const LETTERS = '0123456789bcdfghjkmnpqrstvwxyz';
const END = 7;
const STOP = 4;
const DAY = 3;
const RIDE = 5;
const MINUTES = 24 * 60;
// (as many as fit into the letters of a ride, beside the minute and which stops follow)
const LINES = Math.floor(LETTERS.length ** RIDE / (MINUTES * 4));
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

/**
 * The code of a connection.
 * @param from, to its two ends (codeOf)
 * @param day the one its first ride leaves on, YYYY-MM-DD
 * @param rides [{ time, line, on, off }]: when it leaves (HHMM), its line
 *   (lineCode), and where one gets on and off (shortOf), null where that is
 *   left out
 */
export function writeCode({ from, to, day, rides }) {
  const legs = rides.map(({ time, line, on, off }) => {
    const minute = Number(time.slice(0, 2)) * 60 + Number(time.slice(2));
    const stops = [on, off].map((stop) => (stop === null ? '' : written(stop, STOP)));
    return written(((minute * 2 + (on === null ? 0 : 1)) * 2 + (off === null ? 0 : 1)) * LINES + line, RIDE) + stops.join('');
  });
  return [written(from, END), written(to, END), written((Date.parse(`${day}T00:00:00Z`) - FIRST_DAY) / DAY_MS, DAY), ...legs].join('');
}

/** What a code says, as writeCode() takes it, or null for what is none. */
export function readCode(code) {
  let at = 0;
  const next = (letters) => read(code.slice(at, (at += letters)));
  if ([...code].some((letter) => !LETTERS.includes(letter))) return null;
  const [from, to, days] = [next(END), next(END), next(DAY)];
  const rides = [];
  while (at < code.length) {
    const ride = next(RIDE);
    const kind = Math.floor(ride / LINES);
    const [on, off] = [kind & 2, kind & 1].map((follows) => (follows ? next(STOP) : null));
    const minute = kind >> 2;
    if (minute >= MINUTES) return null;
    rides.push({ time: `${String(Math.floor(minute / 60)).padStart(2, '0')}${String(minute % 60).padStart(2, '0')}`, line: ride % LINES, on, off });
  }
  // (cut off, longer than a search gives, or without where one changes)
  if (at !== code.length || !rides.length || rides.length > MAX_RIDES || rides.slice(0, -1).some(({ off }) => off === null)) return null;
  return { from, to, day: new Date(FIRST_DAY + days * DAY_MS).toISOString().slice(0, 10), rides };
}
