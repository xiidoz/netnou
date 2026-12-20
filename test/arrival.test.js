// The page's rules for the departures of a stop opened from a trip, from its
// arrival there (#428; public/panel.js): where the list starts, how many
// minutes each departure leaves to change, which ones the trip will now miss
// and which of those stay, and the minutes to change as typed in the settings.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeRows, readChange, startOf, stepChange } from '../public/panel.js';

const T = (hhmm, seconds = 0) => Date.parse(`2026-11-16T${hhmm}:00Z`) / 1000 + seconds;
const dep = (trip, hhmm, delay = 0) => ({ trip, planned: T(hhmm), delay, line: trip, mode: 'tram', to: '', platform: '', cancelled: false, warnings: [] });
const said = (rows) => rows.map(({ dep: { trip }, kind, minutes, by }) => (kind === 'missed' ? `${trip} missed by ${by}` : `${trip} ${kind} ${minutes}`));

test('the list starts at the minute of the expected arrival plus the minutes to change; a change of the minutes starts it afresh', () => {
  assert.equal(startOf({ planned: T('13:44'), delay: 0 }, 1), T('13:45'));
  assert.equal(startOf({ planned: T('13:44'), delay: 130 }, 1), T('13:47'));
  // (a delay not known: the planned time counts)
  assert.equal(startOf({ planned: T('13:44'), delay: null }, 3), T('13:47'));
  assert.equal(startOf({ planned: T('13:44', 40), delay: 0 }, 13), T('13:57'));
});

test('each departure the minutes it leaves to change; below the minutes set "short"; in the minute of the arrival or before it missed, by how much', () => {
  // (the U1 due at 13:44 is 2 minutes late: S4 13:45, tram 11 and S3 13:46, U2 13:47)
  const arrival = { planned: T('13:44'), delay: 120 };
  const rows = changeRows([dep('S4', '13:45'), dep('11', '13:44', 120), dep('S3', '13:46'), dep('U2', '13:46', 60), dep('S1', '14:00')], arrival, 3, T('13:37'));
  assert.deepEqual(said(rows), ['S4 missed by 1', '11 missed by 0', 'S3 missed by 0', 'U2 short 1', 'S1 change 14']);
  // (a departure whose delay is not known counts by its planned time)
  assert.deepEqual(said(changeRows([dep('X', '13:50', null)], arrival, 1, T('13:37'))), ['X change 4']);
});

test('of more than three missed, the earliest stays, the first one offered, and the two closest; in the order they leave', () => {
  const arrival = { planned: T('13:44'), delay: 600 };
  const missed = ['13:45', '13:46', '13:47', '13:48', '13:49', '13:50', '13:52', '13:53'].map((hhmm, k) => dep(`m${k}`, hhmm));
  const rows = changeRows([...missed, dep('S1', '14:00')], arrival, 1, T('13:37'));
  assert.deepEqual(said(rows), ['m0 missed by 9', 'm6 missed by 2', 'm7 missed by 1', 'S1 change 6']);
  // (three or fewer: all of them)
  assert.deepEqual(said(changeRows(missed.slice(5), arrival, 1, T('13:37'))), ['m5 missed by 4', 'm6 missed by 2', 'm7 missed by 1']);
});

test('a departure that has left goes, as departed rows do; the one after it is then the earliest missed', () => {
  const arrival = { planned: T('13:44'), delay: 600 };
  const missed = ['13:45', '13:46', '13:47', '13:48', '13:49'].map((hhmm, k) => dep(`m${k}`, hhmm));
  assert.deepEqual(said(changeRows(missed, arrival, 1, T('13:46', 31))), ['m2 missed by 7', 'm3 missed by 6', 'm4 missed by 5']);
  assert.deepEqual(said(changeRows(missed, arrival, 1, T('13:45', 31))), ['m1 missed by 8', 'm3 missed by 6', 'm4 missed by 5']);
});

test('the minutes to change as typed: digits of any script, rounded, from 1 to 60; nothing for what is no number', () => {
  assert.equal(readChange('13'), 13);
  assert.equal(readChange(' 13 '), 13);
  assert.equal(readChange('١٣'), 13);
  assert.equal(readChange('۱۵'), 15);
  assert.equal(readChange('１３'), 13);
  assert.equal(readChange('१३'), 13);
  assert.equal(readChange('13.6'), 14);
  assert.equal(readChange('13,4'), 13);
  assert.equal(readChange('0'), 1);
  assert.equal(readChange('75'), 60);
  assert.equal(readChange(''), null);
  assert.equal(readChange('x'), null);
  assert.equal(readChange('-'), null);
});

test('the keys of the minutes to change: up and down by 1, page up and page down by 5, within 1 to 60; other keys are not theirs', () => {
  assert.equal(stepChange(13, 'ArrowUp'), 14);
  assert.equal(stepChange(13, 'ArrowDown'), 12);
  assert.equal(stepChange(13, 'PageUp'), 18);
  assert.equal(stepChange(13, 'PageDown'), 8);
  assert.equal(stepChange(1, 'ArrowDown'), 1);
  assert.equal(stepChange(3, 'PageDown'), 1);
  assert.equal(stepChange(58, 'PageUp'), 60);
  assert.equal(stepChange(60, 'ArrowUp'), 60);
  assert.equal(stepChange(13, 'Enter'), null);
  assert.equal(stepChange(13, 'Home'), null);
});
