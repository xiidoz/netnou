// The clock a time of day is chosen on where the screen is touched (#470):
// its dial, on which a finger picks the hour and then the minute, and the two
// numbers above it, which can be typed as well. A part of a time is 'hour',
// from 0 to 23, or 'minute'. Where the visitor's clocks go to 24, the hours
// stand in two rings, 1 to 12 and inside of them 13 to 00, as phones have it;
// where they go to 12 twice a day (`halves`, what those are called:
// dayHalves in i18n.js) there is one ring, for the half that is chosen.
// Without the page around it, so that it can be tested as it is
// (test/clock.test.js).

/** How far from the middle the numbers stand, of the way to the edge; style.css goes by these too (app.js, drawDial). */
export const RINGS = { outer: 0.82, inner: 0.54 };
// Nearer to the middle than this a finger points at no number.
const MIDDLE = 0.2;

const MINUTES_APART = 5;
const twoDigits = (number) => String(number).padStart(2, '0');
const firstOfHalf = (hour) => (hour < 12 ? 0 : 12);

export function splitTime(time) {
  const [hour, minute] = time.split(':').map(Number);
  return { hour, minute };
}

export const joinTime = ({ hour, minute }) => `${twoDigits(hour)}:${twoDigits(minute)}`;

/** A part of a time as it stands above the dial. */
export const numberText = (part, value, halves) => (part === 'hour' && halves ? String(value % 12 || 12) : twoDigits(value));

/**
 * The numbers on the dial, in their order.
 * @param hour the one that is chosen, which says what half of the day it is
 * @returns [{ value, text, at, inner }]: `at` which of the twelve places
 */
export function numbersOn(part, halves, hour) {
  if (part === 'minute') return Array.from({ length: 12 }, (_, at) => ({ value: at * MINUTES_APART, text: twoDigits(at * MINUTES_APART), at, inner: false }));
  if (halves) return Array.from({ length: 12 }, (_, at) => ({ value: firstOfHalf(hour) + at, text: String(at || 12), at, inner: false }));
  return Array.from({ length: 24 }, (_, value) => ({ value, text: value ? String(value) : '00', at: value % 12, inner: value === 0 || value > 12 }));
}

/** How far around the dial a point is, 0 at the top and 0.25 at the right. */
export const turnAt = (x, y) => (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1;

/**
 * What a finger on the dial picks; null where it is in the middle.
 * @param x how far it is from the middle to the right, 1 at the edge
 * @param y and downwards
 * @param exact every minute, for a finger that is moved, rather than those that stand there
 */
export function pickedAt(x, y, part, halves, hour, exact = false) {
  const far = Math.hypot(x, y);
  if (far < MIDDLE) return null;
  const turn = turnAt(x, y);
  if (part === 'minute' && exact) return Math.round(turn * 60) % 60;
  const at = Math.round(turn * 12) % 12;
  const inner = part === 'hour' && !halves && far < (RINGS.outer + RINGS.inner) / 2;
  return numbersOn(part, halves, hour).find((one) => one.at === at && one.inner === inner).value;
}

/** Where the hand points for a value: `turn`, how far around, 0 at the top and 0.5 at the bottom, and `far` from the middle (RINGS). */
export function handOn(part, value, halves) {
  if (part === 'minute') return { turn: value / 60, far: RINGS.outer };
  return { turn: (value % 12) / 12, far: !halves && (value === 0 || value > 12) ? RINGS.inner : RINGS.outer };
}

// How hard the hand is drawn to where it is to be (per second), as by a spring that does not swing: it is there in about
// a third of a second, and behind a finger by so little that the finger is over it.
const DRAWN = 22;
const DRAWN_QUICK = 70;

/**
 * The hand a moment later, on its way to where it is to be: it sets off
 * gently, goes the short way around and does not go beyond it. Where it goes
 * is up to where it is and how fast it moves alone, so it can be sent
 * somewhere else on the way.
 * @param hand where it is, { turn, far }, with how fast it moves (`speed`) once it does
 * @param to where it is to be; what is returned once it is there
 * @param ms how much later
 * @param quick whether it follows a finger
 */
export function glided(hand, to, ms, quick = false) {
  const drawn = quick ? DRAWN_QUICK : DRAWN;
  const seconds = ms / 1000;
  const step = (off, speed) => {
    const by = (speed + drawn * off) * seconds;
    const left = Math.exp(-drawn * seconds);
    return [(off + by) * left, (speed - drawn * by) * left];
  };
  const { speed = [0, 0] } = hand;
  const [turn, turning] = step(((hand.turn - to.turn + 1.5) % 1) - 0.5, speed[0]);
  const [far, moving] = step(hand.far - to.far, speed[1]);
  if (Math.abs(turn) < 0.0005 && Math.abs(far) < 0.002) return to;
  return { turn: (to.turn + turn + 1) % 1, far: to.far + far, speed: [turning, moving] };
}

/** What an arrow key goes to: the next number on the dial, around it. Null for any other key. */
export function numberTowards(part, value, key, halves) {
  const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[key];
  if (!by) return null;
  if (part === 'minute') return ((by > 0 ? Math.floor(value / MINUTES_APART) + 1 : Math.ceil(value / MINUTES_APART) - 1) * MINUTES_APART + 60) % 60;
  return halves ? firstOfHalf(value) + ((value % 12) + by + 12) % 12 : (value + by + 24) % 24;
}

/** The digits of what is typed, whichever a keyboard has: "۱۸" is 18. (The ten of a script follow each other, from its zero.) */
export function digitsOf(text) {
  const isDigit = (code) => /\p{Nd}/u.test(String.fromCodePoint(code));
  return Array.from(text.match(/\p{Nd}/gu) ?? [], (digit) => {
    const code = digit.codePointAt(0);
    let zero = code;
    while (isDigit(zero - 1)) zero -= 1;
    return (code - zero) % 10;
  }).join('');
}

/** The time that is typed, "18:32", from the digits of its two numbers; null where they are none. In a half of the day (that of `hour`) 6 is the 6 of that half, and 18 is 18. */
export function readTyped(hourText, minuteText, halves, hour) {
  if (!hourText || !minuteText || Number(hourText) > 23 || Number(minuteText) > 59) return null;
  const typed = Number(hourText);
  return joinTime({ hour: halves && typed > 0 && typed <= 12 ? firstOfHalf(hour) + (typed % 12) : typed, minute: Number(minuteText) });
}

/** Whether a number that is typed has all its digits, as no other can follow. */
export function typedWhole(part, text, halves) {
  if (!text || Number(text) > (part === 'hour' ? 23 : 59)) return false;
  return text.length === 2 || Number(text) > (part === 'minute' ? 5 : halves ? 1 : 2);
}
