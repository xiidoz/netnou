// Worker thread entry: searches connections for the server (journeys.js,
// #429). On a large network one search takes up to a second: here it does not
// stop the thread that answers requests.
//
// The timetable is not copied. As the thread that reads the realtime feed does
// (realtime-worker.js), this one lays a schedule of its own over the bytes of
// the dataset that threads share, and the arrays of the search over that, once.
//
// It takes, in the order they are sent:
//   { realtime: columns or null }   the live data for the questions after it:
//                                   a copy of a Snapshot's columns, or none
//   { id, question }                a search (connections in journeys.js, or
//                                   missed where it has `changes`),
//                                   answered { id, answer } or { id, error }
// Which questions it gets, and when, is for JourneyThread in journeys-thread.js
// to say.

import { parentPort, workerData } from 'node:worker_threads';
import { datasetFrom } from './dataset.js';
import { reason } from './files.js';
import { Journeys } from './journeys.js';
import { Snapshot } from './snapshot.js';
import { setTimeZone } from './time.js';
import { Schedule } from './timetable.js';

const { shared, timeZone, rideKinds } = workerData;
// (the zone is module state and so of each thread: service days begin by it)
setTimeZone(timeZone);
const journeys = new Journeys(new Schedule(datasetFrom(shared, { lists: ['dates'] })), rideKinds);
let realtime = null;

parentPort.on('message', (message) => {
  if ('realtime' in message) {
    realtime = message.realtime ? new Snapshot(message.realtime) : null;
    return;
  }
  const { id, question } = message;
  try {
    parentPort.postMessage({ id, answer: question.changes ? { missed: journeys.missed({ ...question, realtime }) } : journeys.connections({ ...question, realtime }) });
  } catch (err) {
    parentPort.postMessage({ id, error: reason(err) });
  }
});
